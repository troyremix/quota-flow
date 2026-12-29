import {buildPushPayload} from '@block65/webcrypto-web-push'
import {z} from 'zod'
import {alertPreferences,alertsFor,muted,type Alert} from '../src/core/alerts'
import type {LiveFeed} from '../src/core/live'
import type {Database} from './api'

export type PushEnv={QF_PUSH_KEYS?:string}
const b64=(n:number)=>z.string().length(n).regex(/^[A-Za-z0-9_-]+$/)
const keys=z.strictObject({publicKey:b64(87),privateKey:b64(43)})
type Keys=z.infer<typeof keys>
function credentials(env:PushEnv){
  try{return keys.parse(JSON.parse(env.QF_PUSH_KEYS??''))}catch{return null}
}
export function trustedEndpoint(value:string){
  if(!/^https:\/\/[a-z0-9.-]+\/[^\s\\#]+$/.test(value)||value.length>2048)return false
  const u=new URL(value)
  if(u.port||u.username||u.password||u.hash||u.href!==value)return false
  if(u.hostname==='web.push.apple.com')return /^\/[A-Za-z0-9_-]+$/.test(u.pathname)
  if(u.hostname==='fcm.googleapis.com')return /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:-]+$/.test(u.pathname)
  if(u.hostname==='updates.push.services.mozilla.com')return /^\/wpush\/v[12]\/[A-Za-z0-9_-]+$/.test(u.pathname)
  return /^[a-z0-9.-]+\.notify\.windows\.com$/.test(u.hostname)&&u.pathname==='/'&&u.search.startsWith('?token=')
}
const browser=z.string().regex(/^[0-9a-f]{32}$/)
const channel=z.strictObject({
  endpoint:z.string().refine(value=>{try{return trustedEndpoint(value)}catch{return false}}),
  keys:z.strictObject({auth:b64(22),p256dh:b64(87)}),
})
const edit=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('register'),subscription:channel,preferences:alertPreferences}),
  z.strictObject({action:z.literal('test')}),
  z.strictObject({action:z.literal('remove')}),
])
type Row={id:string;subscription:string;preferences:string;seen:string;tested_at:number}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store',Vary:'oai-authenticated-user-id','X-Content-Type-Options':'nosniff',
}})
const invalid=(status=400)=>reply({error:'Notification settings unavailable'},status)
async function send(to:string,credentials:Keys,origin:string,data:{title:string;body:string;tag:string}){
  const target=channel.parse(JSON.parse(to))
  const payload=await buildPushPayload({data,options:{ttl:900,urgency:'normal'}},
    {...target,expirationTime:null},{...credentials,subject:origin})
  const headers=new Headers(payload.headers)
  headers.delete('content-length')
  const response=await fetch(target.endpoint,{...payload,headers,redirect:'error',signal:AbortSignal.timeout(5500)})
  await response.body?.cancel()
  return response.status
}
async function remove(db:Database,owner:string,row:Row){
  await db.prepare('DELETE FROM notification_devices WHERE owner=? AND id=? AND subscription=?')
    .bind(owner,row.id,row.subscription).run()
}

export async function pushAPI(request:Request,db:Database,env:PushEnv,now=Date.now()){
  const owner=request.headers.get('oai-authenticated-user-id')
  if(!owner)return invalid(401)
  if(request.headers.get('X-QuotaFlow')!=='1')return invalid(403)
  const id=browser.safeParse(request.headers.get('X-QuotaFlow-Browser'))
  if(!id.success)return invalid()
  const current=()=>db.prepare('SELECT id,subscription,preferences,seen,tested_at FROM notification_devices WHERE owner=? AND id=?')
    .bind(owner,id.data).first<Row>()
  const vapid=credentials(env)
  if(request.method==='GET'){
    const row=await current()
    return reply({publicKey:vapid?.publicKey??null,preferences:row?JSON.parse(row.preferences):null})
  }
  if(request.method!=='POST')return invalid(405)
  const origin=new URL(request.url).origin
  if(request.headers.get('Origin')!==origin)return invalid(403)
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return invalid(415)
  if(Number(request.headers.get('Content-Length'))>4096)return invalid(413)
  const bytes=await request.arrayBuffer()
  if(bytes.byteLength>4096)return invalid(413)
  const action=edit.safeParse(JSON.parse(new TextDecoder().decode(bytes)))
  if(!action.success)return invalid()
  const a=action.data
  if(a.action==='remove'){
    await db.prepare('DELETE FROM notification_devices WHERE owner=? AND id=?').bind(owner,id.data).run()
    return reply({ok:true})
  }
  if(!vapid)return invalid(503)
  if(a.action==='register'){
    const existing=await current()
    const count=await db.prepare('SELECT COUNT(*) AS n FROM notification_devices WHERE owner=?').bind(owner).first<{n:number}>()
    if(!existing&&(count?.n??0)>=12)return invalid(429)
    const sub=JSON.stringify(a.subscription)
    await db.prepare('UPDATE notification_devices SET id=? WHERE owner=? AND subscription=? AND NOT EXISTS(SELECT 1 FROM notification_devices WHERE owner=? AND id=?)')
      .bind(id.data,owner,sub,owner,id.data).run()
    await db.prepare('INSERT INTO notification_devices (owner,id,subscription,preferences,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET subscription=excluded.subscription,preferences=excluded.preferences,updated_at=excluded.updated_at')
      .bind(owner,id.data,sub,JSON.stringify(a.preferences),now).run()
    return reply({ok:true})
  }
  const row=await current()
  if(!row)return invalid(404)
  const result=await db.prepare('UPDATE notification_devices SET tested_at=? WHERE owner=? AND id=? AND tested_at<=?')
    .bind(now,owner,id.data,now-60000).run()
  if(!result.meta.changes)return invalid(429)
  const code=await send(row.subscription,vapid,origin,{title:'QuotaFlow',body:'测试通知已送达这台设备。',tag:'test'})
  if(code===404||code===410){await remove(db,owner,row);return invalid(410)}
  return code<300?reply({ok:true}):invalid(502)
}

// Claim notifications once per device and confirmed cycle, even across concurrent
// uploads. Silent hours drop events rather than delaying them until morning.
async function dispatch(db:Database,owner:string,row:Row,events:Alert[],now:number,vapid:Keys,origin:string){
  const prefs=alertPreferences.parse(JSON.parse(row.preferences))
  const seen:string[]=JSON.parse(row.seen)
  const fresh=events.filter(e=>prefs[e.kind]&&!seen.includes(e.id))
  if(!fresh.length)return
  const updated=JSON.stringify([...seen,...fresh.map(e=>e.id)].slice(-256))
  const change=await db.prepare('UPDATE notification_devices SET seen=? WHERE owner=? AND id=? AND seen=? AND subscription=? AND preferences=?')
    .bind(updated,owner,row.id,row.seen,row.subscription,row.preferences).run()
  if(!change.meta.changes||muted(prefs,now))return
  const body=fresh.slice(0,3).map(e=>e.line).join('\n')+(fresh.length>3?'\n另有 '+(fresh.length-3)+' 条':'')
  try{
    const status=await send(row.subscription,vapid,origin,{title:'QuotaFlow',body,tag:'quota-'+now})
    if(status===404||status===410)await remove(db,owner,row)
    else if(status>=400)throw Error('Push service unavailable')
  }catch{
    // Restore the claim only if the device has not changed since this attempt.
    await db.prepare('UPDATE notification_devices SET seen=? WHERE owner=? AND id=? AND seen=?')
      .bind(row.seen,owner,row.id,updated).run()
  }
}

export async function notifySample(db:Database,env:PushEnv,origin:string,owner:string,before:LiveFeed,after:LiveFeed){
  const vapid=credentials(env)
  if(!vapid)return
  const events=alertsFor(before,after)
  if(!events.length)return
  const rows=await db.prepare("SELECT json_group_array(json_object('id',id,'subscription',subscription,'preferences',preferences,'seen',seen)) AS devices FROM notification_devices WHERE owner=?")
    .bind(owner).first<{devices:string}>()
  const devices:Row[]=JSON.parse(rows?.devices??'[]')
  await Promise.allSettled(devices.map(row=>dispatch(db,owner,row,events,after.receivedAt,vapid,origin)))
}
