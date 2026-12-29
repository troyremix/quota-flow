import githubAppJwt from 'universal-github-app-jwt'
import {z} from 'zod'
import type {Database} from './api'
import {gitLogin} from '../src/core/github'
import {callGithub,json,RemoteFailure,type Account} from './github-client'

export type GitEnv={DB:Database;QF_GH_ACCOUNT?:string;QF_GH_KEY?:string;QF_GH_VIEWER?:string;QF_GH_INITIAL?:string;QF_GH_CHECK_UNTIL?:string}
export function configured(env:GitEnv):Account|null{
  const [login,raw]=(env.QF_GH_ACCOUNT??'').split(':')
  const id=Number(raw)
  return gitLogin.safeParse(login).success&&Number.isSafeInteger(id)&&id>0?{login,id}:null
}
export async function visitor(req:Request,env:GitEnv){
  const who=req.headers.get('oai-authenticated-user-id')
  if(!who||!env.QF_GH_VIEWER)return null
  if(env.QF_GH_VIEWER!=='paired-owner:v1')return who===env.QF_GH_VIEWER?who:null
  // Compare the trusted gateway header inside the same database as the
  // original pairing. This value never passes through a data export.
  const verified=await env.DB.prepare('SELECT slot FROM github_owner WHERE slot=1 AND owner=?')
    .bind(who).first<{slot:number}>()
  return verified?.slot===1?who:null
}
export const canInstall=(env:GitEnv)=>!!env.QF_GH_KEY&&!!env.QF_GH_VIEWER
type AppRow={owner:string;slug:string;sealed:string;nonce:string;expires:number}
export const getApp=(db:Database,owner:string)=>db.prepare(
  'SELECT owner,slug,sealed,nonce,expires FROM github_apps WHERE owner=?').bind(owner).first<AppRow>()
export const installLink=(slug:string)=>'https://github.com/apps/'+slug+'/installations/new'
const slugSchema=z.string().regex(/^[a-z0-9-]+$/i)
const appCredentials=z.object({id:z.number().int().positive(),pem:z.string().max(12000)})
const permissions={metadata:'read',contents:'read',issues:'read',pull_requests:'read'}
const encoder=new TextEncoder()
const encode=(v:Uint8Array)=>btoa(String.fromCharCode(...v))
const decode=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
async function key(env:GitEnv){
  return crypto.subtle.importKey('raw',decode(env.QF_GH_KEY!),{name:'AES-GCM'},false,['encrypt','decrypt'])
}
async function seal(env:GitEnv,owner:string,app:z.infer<typeof appCredentials>){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(owner)},
    await key(env),encoder.encode(JSON.stringify(app)))
  return encode(iv)+'.'+encode(new Uint8Array(data))
}
async function openKey(env:GitEnv,row:AppRow){
  const [iv,cipher]=row.sealed.split('.')
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:encoder.encode(row.owner)},
    await key(env),decode(cipher))
  return appCredentials.parse(JSON.parse(new TextDecoder().decode(plain)))
}

// GitHub delivers an RSA PRIVATE KEY (PKCS#1). Web Crypto expects a
// PrivateKeyInfo (PKCS#8) envelope. Only the encoding changes.
export function asPkcs8(pem:string){
  if(pem.startsWith('-----BEGIN PRIVATE KEY-----'))return pem
  if(!pem.startsWith('-----BEGIN RSA PRIVATE KEY-----'))throw new Error('Unsupported PEM')
  const der=decode(pem.replace(/-----[^-]+-----|\s/g,''))
  const length=(n:number)=>[0x82,n>>8,n&255]
  if(der.length<256||der.length>8192)throw new Error('Invalid PEM')
  const content=[2,1,0,48,13,6,9,42,134,72,134,247,13,1,1,1,5,0,4,...length(der.length),...der]
  return '-----BEGIN PRIVATE KEY-----\n'+encode(new Uint8Array([48,...length(content.length),...content]))+'\n-----END PRIVATE KEY-----'
}

export async function installation(env:GitEnv,account:Account,row:AppRow){
  const app=await openKey(env,row)
  const jwt=await githubAppJwt({id:app.id,privateKey:asPkcs8(app.pem)})
  const link=await json(await callGithub('/users/'+account.login+'/installation',jwt.token))
  const data=z.object({id:z.number().int().positive(),app_id:z.number(),account:z.object({id:z.number()}),
    suspended_at:z.string().nullable()}).parse(link)
  if(data.app_id!==app.id||data.account.id!==account.id||data.suspended_at)throw new RemoteFailure(403)
  // Pin the token to four read permissions even if the owner later expands
  // their app's grants. The short-lived token lives only in this invocation.
  const token=await json(await callGithub('/app/installations/'+data.id+'/access_tokens',jwt.token,'POST',{permissions}))
  return {id:data.id,token:z.object({token:z.string().min(1)}).parse(token).token}
}

export async function beginRegistration(db:Database,owner:string,now:number){
  const nonce=crypto.randomUUID()
  const saved=await db.prepare("INSERT INTO github_apps(owner,nonce,expires) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET nonce=excluded.nonce, expires=excluded.expires WHERE github_apps.sealed=''")
    .bind(owner,nonce,now+55*60_000).run()
  return saved.meta.changes===1?nonce:null
}
const privateHeaders={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
const redirect=(href:string)=>new Response(null,{status:303,headers:{...privateHeaders,Location:href}})
function registerPage(origin:string,state:string){
  const secret=crypto.randomUUID()
  const manifest=JSON.stringify({
    name:'QuotaFlow-'+state.slice(0,12),url:origin,public:false,
    redirect_url:origin+'/github/manifest',setup_url:origin+'/github/installed',setup_on_update:true,
    description:'Read-only project tracking for your personal QuotaFlow.',
    default_permissions:permissions,default_events:[],request_oauth_on_install:false,
    hook_attributes:{active:false,url:origin+'/github/events'},
  }).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
  return new Response('<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>连接 GitHub</title>'+
    '<form method="post" action="https://github.com/settings/apps/new?state='+state+'"><input name="manifest" type="hidden" value="'+manifest+'"><button>前往 GitHub 创建只读应用</button></form>'+
    '<script nonce="'+secret+'">document.forms[0].submit()</script></html>',{headers:{...privateHeaders,
    'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action https://github.com; script-src 'nonce-"+secret+"'"}})
}
// GitHub's one-time manifest code is valid for at most an hour. On an
// explicit rate response leave it only in the original callback URL. A
// same-page refresh retries the exchange without creating a second app.
function delayedRegistration(seconds:number){
  return new Response('<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="refresh" content="'+seconds+'"><title>正在连接 GitHub</title>'+
    '<style>body{color-scheme:light dark;max-width:30rem;margin:12vh auto;padding:24px;font:16px/1.6 system-ui}h1{font-size:1.45rem}</style>'+
    '<h1>GitHub 暂时限制请求</h1><p>请保留这个页面，约 '+Math.ceil(seconds/60)+' 分钟后会自动继续授权。无需重复创建应用。</p></html>',{
    headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8','Retry-After':String(seconds),
      'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'"}})
}
export async function githubRegistration(req:Request,env:GitEnv,now=Date.now()){
  const account=configured(env),owner=await visitor(req,env)
  if(!account||!owner||!canInstall(env))return new Response('Forbidden',{status:403,headers:privateHeaders})
  if(req.method!=='GET')return new Response('Not found',{status:404,headers:privateHeaders})
  const url=new URL(req.url)
  const failed=()=>redirect('/#projects/github-error')
  if(url.pathname==='/github/installed')return redirect('/#projects/github')
  const state=url.searchParams.get('state')??''
  if(!z.string().uuid().safeParse(state).success)return failed()
  const row=await getApp(env.DB,owner)
  if(!row||row.sealed||row.nonce!==state||row.expires<=now)return failed()
  if(url.pathname==='/github/connect')return registerPage(url.origin,state)
  const code=url.searchParams.get('code')??''
  if(!/^[A-Za-z0-9_-]{8,160}$/.test(code))return failed()
  const used=await env.DB.prepare("UPDATE github_apps SET expires=0 WHERE owner=? AND nonce=? AND expires>? AND sealed=''")
    .bind(owner,state,now).run()
  if(!used.meta.changes)return failed()
  try{
    const response=await json(await callGithub('/app-manifests/'+code+'/conversions','','POST'))
    const manifest=appCredentials.extend({owner:z.object({id:z.number()}),slug:slugSchema,
      permissions:z.record(z.string(),z.string())}).parse(response)
    if(manifest.owner.id!==account.id||Object.entries(manifest.permissions).some(([k,v])=>v!=='read'||!Object.hasOwn(permissions,k)))return failed()
    const value=await seal(env,owner,appCredentials.parse(manifest))
    const ready=await env.DB.prepare("UPDATE github_apps SET nonce='',sealed=?,slug=? WHERE owner=? AND nonce=? AND sealed=''")
      .bind(value,manifest.slug,owner,state).run()
    return ready.meta.changes?redirect(installLink(manifest.slug)):failed()
  }catch(e){
    if(e instanceof RemoteFailure&&e.retryAt>now&&e.retryAt+5000<row.expires){
      const restored=await env.DB.prepare("UPDATE github_apps SET expires=? WHERE owner=? AND nonce=? AND expires=0 AND sealed=''")
        .bind(row.expires,owner,state).run()
      if(restored.meta.changes)return delayedRegistration(Math.ceil((e.retryAt-now)/1000)+2)
    }
    return failed()
  }
}
