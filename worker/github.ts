import {z} from 'zod'
import {gitCatalog,gitResponse,type GitResponse} from '../src/core/github'
import {beginRegistration,canInstall,configured,getApp,installation,installLink,visitor,type GitEnv} from './github-app'
import {readBoards,readRepositories,RemoteFailure,type Account} from './github-client'
import {readPublicActivity} from './github-feed'

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',Vary:'oai-authenticated-user-id',
}})
const reject=(status:number)=>reply({error:'GitHub request rejected'},status)
const ttl=5*60_000
const manualCooldown=45_000
const cacheSchema=gitResponse.pick({catalog:true,boards:true,installUrl:true})
type CacheRow={refreshed:number;lock_until:number;retry_at:number;payload:string}
const getScope=(account:Account,app?:{owner:string;slug:string})=>'gh:'+account.id+':'+(app?app.owner+':'+app.slug:'public')
type App=NonNullable<Awaited<ReturnType<typeof getApp>>>
const blank=(now:number):GitResponse=>({
  catalog:null,state:'unconfigured',canInstall:false,installUrl:null,boards:'unknown',warning:null,retryAt:0,now,
})

// Optional first import for a public account when the shared anonymous
// budget is exhausted. Preserve the API retry window, never replace a fresh
// catalog, never load a private repository or write to an installation scope.
async function initialCache(env:GitEnv,account:Account,now:number,row:CacheRow|null){
  const seed=env.QF_GH_INITIAL
  if(!seed||seed.length>8192||!row||row.lock_until>now||row.retry_at<=now)return row
  try{
    const bytes=Uint8Array.from(atob(seed),c=>c.charCodeAt(0))
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const catalog=gitCatalog.parse(await new Response(stream).json())
    if(catalog.login!==account.login||catalog.at<=row.refreshed||catalog.at>now||now-catalog.at>86400000||
      catalog.limited||!catalog.projects.length||catalog.projects.some(p=>p.private||p.board||p.incomplete||!p.details))return row
    const payload=JSON.stringify({catalog,boards:'unknown',installUrl:null})
    const saved=await env.DB.prepare('UPDATE github_catalogs SET refreshed=?,payload=? WHERE scope=? AND refreshed=? AND lock_until<=? AND retry_at>?')
      .bind(catalog.at,payload,getScope(account),row.refreshed,now,now).run()
    return saved.meta.changes?{...row,refreshed:catalog.at,payload}:row
  }catch{return row}
}

// A separate activity timestamp never implies that the task list has been
// refreshed. Keep the server's REST deadline intact across all devices.
async function activity(env:GitEnv,account:Account,result:GitResponse,row:CacheRow,force:boolean):Promise<GitResponse>{
  const {catalog,now}=result
  if(!catalog||catalog.login!==account.login||catalog.projects.some(p=>p.private||p.board)||
    row.lock_until>now||now-(catalog.feed?.at??catalog.at)<(force?manualCooldown:ttl))return result
  const scope=getScope(account),lock=now+30000
  const claim=await env.DB.prepare('UPDATE github_catalogs SET lock_until=? WHERE scope=? AND lock_until<=? AND retry_at>? AND refreshed=?')
    .bind(lock,scope,now,now,row.refreshed).run()
  if(!claim.meta.changes)return result
  try{
    const fresh=gitCatalog.parse(await readPublicActivity(catalog,now))
    const payload=JSON.stringify(cacheSchema.parse({...result,catalog:fresh}))
    if(new TextEncoder().encode(payload).length>1_650_000)throw new RemoteFailure(413)
    const saved=await env.DB.prepare('UPDATE github_catalogs SET payload=?,lock_until=0 WHERE scope=? AND lock_until=?')
      .bind(payload,scope,lock).run()
    return saved.meta.changes?{...result,catalog:fresh}:result
  }catch{
    await env.DB.prepare('UPDATE github_catalogs SET lock_until=0 WHERE scope=? AND lock_until=?').bind(scope,lock).run()
    return result
  }
}

// The service-only public check and the signed-in app use the very same
// catalog. No visitor identity, preferences or private reads enter that cache.
async function sync(env:GitEnv,account:Account,now:number,force:boolean,app?:App):Promise<GitResponse>{
  const scope=getScope(account,app)
  const db=env.DB
  const savedRow=await db.prepare('SELECT refreshed,lock_until,retry_at,payload FROM github_catalogs WHERE scope=?')
    .bind(scope).first<CacheRow>()
  const row=app?savedRow:await initialCache(env,account,now,savedRow)
  const cache=cacheSchema.safeParse(row&&JSON.parse(row.payload))
  const result:GitResponse={...blank(now),...(cache.success?cache.data:{}),state:app?'connected':'public',
    canInstall:canInstall(env),retryAt:row?.retry_at??0}
  // A first installation can reuse public measurements while private
  // access is verified. Data never flows in the opposite direction.
  if(app&&!result.catalog){
    const shared=await db.prepare('SELECT payload FROM github_catalogs WHERE scope=?')
      .bind(getScope(account)).first<{payload:string}>()
    const fallback=cacheSchema.safeParse(shared&&JSON.parse(shared.payload))
    const visible=fallback.success?fallback.data.catalog:null
    if(visible?.login===account.login&&visible.projects.every(p=>!p.private&&!p.board))result.catalog=visible
  }
  if(row?.retry_at&&row.retry_at>now){
    result.warning='rate'
    return app?result:activity(env,account,result,row,force)
  }
  if(row&&row.lock_until>now)return {...result,warning:'busy'}
  if(row&&result.catalog&&now-row.refreshed<(force?manualCooldown:result.catalog.limited?90_000:ttl)){
    return {...result,warning:result.catalog.limited?'partial':null}
  }
  const lock=now+45000
  const claim=await db.prepare('INSERT INTO github_catalogs(scope,lock_until) VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET lock_until=excluded.lock_until WHERE github_catalogs.lock_until<=? AND github_catalogs.refreshed=? AND github_catalogs.retry_at<=?')
    .bind(scope,lock,now,row?.refreshed??0,now).run()
  if(!claim.meta.changes)return {...result,warning:'busy'}
  let retryAt=0
  try{
    const auth=app?await installation(env,account,app):null
    const loaded=await readRepositories({...account,token:auth?.token,previous:result.catalog,now,force})
    let boards:GitResponse['boards']='unknown'
    if(auth){
      try{
        const extra=await readBoards(account.login,auth.token,now)
        loaded.catalog.projects.push(...extra.projects)
        boards=extra.partial?'partial':'ok'
      }catch{boards='restricted'}
    }
    const catalog=gitCatalog.parse(loaded.catalog)
    const installUrl=auth?'https://github.com/settings/installations/'+auth.id:null
    const payload=JSON.stringify({catalog,boards,installUrl})
    if(new TextEncoder().encode(payload).length>1_650_000)throw new RemoteFailure(413)
    retryAt=loaded.retryAt
    const changed=await db.prepare('UPDATE github_catalogs SET refreshed=?,payload=?,lock_until=0,retry_at=? WHERE scope=? AND lock_until=?')
      .bind(now,payload,retryAt,scope,lock).run()
    if(!changed.meta.changes)return {...blank(now),warning:'busy'}
    return {...result,catalog,boards,installUrl,retryAt,warning:retryAt?'rate':catalog.limited?'partial':null}
  }catch(e){
    if(app&&e instanceof RemoteFailure&&[401,403,404].includes(e.status)&&!e.retryAt){
      await db.prepare('DELETE FROM github_catalogs WHERE scope=? AND lock_until=?').bind(scope,lock).run()
      const fallback=await sync(env,account,now,false)
      return {...fallback,state:'install',installUrl:installLink(app.slug),warning:'install',boards:'unknown'}
    }
    retryAt=e instanceof RemoteFailure?e.retryAt:0
    await db.prepare('UPDATE github_catalogs SET lock_until=0,retry_at=? WHERE scope=? AND lock_until=?').bind(retryAt,scope,lock).run()
    if(retryAt&&!app&&row)return activity(env,account,{...result,warning:'rate',retryAt},{...row,retry_at:retryAt},force)
    return {...result,warning:retryAt?'rate':'offline',retryAt,state:app?'unavailable':'public',
      installUrl:app?result.installUrl??installLink(app.slug):null}
  }
}

export async function githubAPI(req:Request,env:GitEnv,now=Date.now()){
  const url=new URL(req.url)
  const account=configured(env),owner=await visitor(req,env)
  const health=url.pathname==='/api/github/public'
  if(!health&&!owner)return reject(401)
  if(req.headers.get('X-QuotaFlow')!=='1')return reject(403)
  if(!account)return reply(blank(now))
  if(health){
    if(req.method!=='GET')return reject(405)
    // Owner-private Sites dispatch also permits a service access check.
    // Its credential supplies no user identity, so only return aggregates
    // from the fixed public GitHub account. Never fall back to a user row.
    const {catalog,warning,retryAt}=await sync(env,account,now,false)
    const rows=catalog?.projects??[]
    return reply({at:catalog?.at??0,warning,retryAt,count:rows.length,activity:catalog?.feed??null,
      changed:rows.filter(p=>p.recent).length,
      originals:rows.filter(p=>!p.fork&&!p.archived).length,
      details:rows.filter(p=>p.details&&!p.incomplete).length,
      issues:rows.reduce((sum,p)=>sum+(p.details?.issues?.total??0),0),
      pulls:rows.reduce((sum,p)=>sum+(p.details?.pulls?.total??0),0)})
  }
  if(!owner)return reject(401)
  let force=false
  const row=await getApp(env.DB,owner)
  if(req.method==='POST'){
    if(req.headers.get('Origin')!==url.origin)return reject(403)
    if(req.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reject(415)
    if(Number(req.headers.get('Content-Length'))>1024)return reject(413)
    const raw=await req.text()
    if(raw.length>1024)return reject(413)
    const value=z.strictObject({action:z.enum(['refresh','register','forget'])}).safeParse(JSON.parse(raw))
    if(!value.success)return reject(400)
    if(value.data.action==='register'){
      if(!canInstall(env))return reject(409)
      const state=await beginRegistration(env.DB,owner,now)
      return state?reply({state}):reject(409)
    }
    if(value.data.action==='forget'){
      if(row){
        const changed=await env.DB.prepare('DELETE FROM github_apps WHERE owner=? AND slug=?').bind(owner,row.slug).run()
        if(!changed.meta.changes)return reject(409)
        if(row.slug)await env.DB.prepare('DELETE FROM github_catalogs WHERE scope=?').bind(getScope(account,row)).run()
      }
      return reply({cleared:true})
    }
    force=true
  }else if(req.method!=='GET')return reject(405)
  return reply(gitResponse.parse(await sync(env,account,now,force,row?.sealed?row:undefined)))
}
