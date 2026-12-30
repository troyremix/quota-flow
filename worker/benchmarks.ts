import {boardSchema,categories,type Category,type Board} from '../src/core/benchmarks'
import {modelSpec} from '../src/core/modelSpecs'
import type {Database} from './api'
import {readBoard} from './scoreSource'
import {directorySchema,discoverSpecs,emptyDirectory} from './publicSpecs'

const minute=60000,hour=60*minute
type Cache<T>={value:T|undefined;refreshing:boolean}

// Compare-and-swap one public source at a time. A new family may bypass a
// daily success TTL, but parallel tabs and repeated pushes share one lease.
// The lease holds the last good value throughout an interrupted refresh.
async function cached<T>(db:Database,key:string,now:number,newFamily:boolean,
  parse:(value:unknown)=>T,load:(previous?:T)=>Promise<{data:T;retrySoon?:boolean}>):Promise<Cache<T>>{
  const saved=await db.prepare('SELECT retry_at,snapshot FROM benchmark_cache WHERE category=?').bind(key)
    .first<{retry_at:number;snapshot:string|null}>()
  let previous:T|undefined,attempt=0,loading=false
  if(saved?.snapshot){
    try{
      const row=JSON.parse(saved.snapshot)
      if(Number.isSafeInteger(row.attempt))attempt=row.attempt
      loading=row.loading===true
      if(row.data)previous=parse(row.data)
    }catch{/* A corrupt row never replaces a validated result. */}
  }
  if(saved&&saved.retry_at>now&&(!newFamily||now-attempt<minute)){
    return {value:previous,refreshing:loading&&now-attempt<30000}
  }
  const lease=JSON.stringify({attempt:now,loading:true,data:previous})
  const claim=await db.prepare('INSERT INTO benchmark_cache(category,retry_at,snapshot) VALUES(?,?,?) ON CONFLICT(category) DO UPDATE SET retry_at=excluded.retry_at,snapshot=excluded.snapshot WHERE retry_at=? AND snapshot IS ?')
    .bind(key,now+hour,lease,saved?.retry_at??-1,saved?.snapshot??'').run()
  if(!claim.meta.changes)return {value:previous,refreshing:true}
  let data=previous,retrySoon=true
  try{
    const next=await load(previous)
    data=next.data
    retrySoon=!!next.retrySoon
  }catch{/* Keep a source outage independent of all other sources. */}
  await db.prepare('UPDATE benchmark_cache SET retry_at=?,snapshot=? WHERE category=? AND snapshot=?')
    .bind(now+(retrySoon?hour:24*hour),JSON.stringify({attempt:now,data}),key,lease).run()
  return {value:data,refreshing:false}
}

function boardCache(db:Database,category:Category,now:number,newFamily:boolean){
  return cached(db,'v2/'+category,now,newFamily,value=>{
    const b=boardSchema.parse(value)
    if(b.category!==category||Date.parse(b.date)>now)throw Error('Invalid cached board')
    return b
  },async previous=>{
    const data=await readBoard(category)
    if(Date.parse(data.date)>now||previous&&data.date<previous.date)throw Error('Unexpected leaderboard date')
    return {data}
  })
}
export async function cachedBoard(db:Database,category:Category,now:number){
  return (await boardCache(db,category,now,false)).value
}

async function tables(db:Database,now:number,newFamily:boolean){
  const boards:Board[]=[]
  let refreshing=false
  for(let i=0;i<categories.length;i+=3){
    const batch=await Promise.allSettled(categories.slice(i,i+3).map(c=>boardCache(db,c,now,newFamily)))
    for(const r of batch)if(r.status==='fulfilled'){
      if(r.value.value)boards.push(r.value.value)
      if(r.value.refreshing)refreshing=true
    }
  }
  return {boards,refreshing}
}

// No account, subscription, model name or selector enters the discovery layer.
export async function publicIntelligence(db:Database,now:number,newFamily=false){
  const [scores,registry]=await Promise.all([
    tables(db,now,newFamily),
    cached(db,'v2/directory',now,newFamily,value=>directorySchema.parse(value),
      prior=>discoverSpecs(prior??emptyDirectory(),now)).catch(()=>({value:undefined,refreshing:false})),
  ])
  return {boards:scores.boards,profiles:registry.value?.profiles??[],refreshing:scores.refreshing||registry.refreshing}
}

export async function benchmarksAPI(req:Request,db:Database,now=Date.now()){
  if(!req.headers.get('oai-authenticated-user-id'))return new Response(null,{status:401})
  if(req.headers.get('X-QuotaFlow')!=='1')return new Response(null,{status:403})
  if(req.method!=='GET')return new Response(null,{status:405})
  if(new URL(req.url).search)return new Response(null,{status:400})
  // Installed 2.2 clients reject IDs that weren't in their bundled catalogue.
  const value=req.headers.get('X-QuotaFlow-Profiles')==='1'?await publicIntelligence(db,now):
    (await tables(db,now,false)).boards.map(b=>({...b,rows:b.rows.filter(r=>modelSpec(r.id))})).filter(b=>b.rows.length)
  return Response.json(value,{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
}
