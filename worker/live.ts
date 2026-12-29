import {z} from 'zod'
import {acceptReport,isResetEstimate,deviceSchema,emptyFeed,feedSchema,POKE_GAP,reportSchema,resetHistory,type LiveFeed} from '../src/core/live'
import {accumulate,extraSchema} from '../src/core/telemetry'
import type {Database} from './api'

const action=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('pair'),device:deviceSchema,previous:deviceSchema.nullable()}),
  z.strictObject({action:z.literal('push'),device:deviceSchema,report:reportSchema,extra:extraSchema.optional()}),
  z.strictObject({action:z.literal('refresh'),device:deviceSchema}),
  z.strictObject({action:z.literal('disconnect'),device:deviceSchema}),
])
type Row={device:string;paired_at:number;received_at:number;requested_at:number;payload:string}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store',Vary:'oai-authenticated-user-id','X-Content-Type-Options':'nosniff',
}})
const invalid=(status=400)=>reply({error:status===409?'Connection changed':'Cannot process request'},status)
const unwrap=(r:Row,extended=false):LiveFeed=>{
  const {codex,gemini,events,insights}=JSON.parse(r.payload)
  return feedSchema.parse({device:r.device,pairedAt:r.paired_at,receivedAt:r.received_at,requestedAt:r.requested_at,
    codex:codex??null,gemini:gemini??null,events:events??[],...(extended&&insights?{insights}:{})})
}
export type OnSample=(owner:string,before:LiveFeed,after:LiveFeed)=>void
export async function liveAPI(request:Request,db:Database,now=Date.now(),onSample?:OnSample){
  const owner=request.headers.get('oai-authenticated-user-id')
  if(!owner)return invalid(401)
  if(request.headers.get('X-QuotaFlow')!=='1')return invalid(403)
  const url=new URL(request.url)
  const extended=request.headers.get('X-QuotaFlow-Version')==='2'
  const get=()=>db.prepare('SELECT device, paired_at, received_at, requested_at, payload FROM quota_feeds WHERE owner=?').bind(owner).first<Row>()
  if(request.method==='GET'){
    if(url.searchParams.get('watch')==='1'){
      const head=await db.prepare('SELECT device,received_at,requested_at FROM quota_feeds WHERE owner=?').bind(owner).first<Pick<Row,'device'|'received_at'|'requested_at'>>()
      return reply({device:head?.device??null,receivedAt:head?.received_at??0,requestedAt:head?.requested_at??0,serverTime:now})
    }
    const stored=await get()
    const marker=request.headers.get('X-QuotaFlow-Sample')
    if(extended&&stored&&marker===[stored.paired_at,stored.received_at,stored.requested_at].join('-'))
      return reply({unchanged:true,serverTime:now})
    return reply({feed:stored?unwrap(stored,extended):null,serverTime:now})
  }
  if(request.method!=='POST')return invalid(405)
  if(request.headers.get('Origin')!==url.origin)return invalid(403)
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return invalid(415)
  if(Number(request.headers.get('Content-Length'))>196608)return invalid(413)
  const bytes=await request.arrayBuffer()
  if(bytes.byteLength>196608)return invalid(413)
  const parsed=action.safeParse(JSON.parse(new TextDecoder().decode(bytes)))
  if(!parsed.success)return invalid()
  const a=parsed.data
  if(a.action==='pair'){
    // Pairing is an explicit owner action. An unpaired client can never
    // reconnect itself or silently take over from another computer.
    const row=await get()
    if(row&&row.device===a.device)return reply({feed:unwrap(row,extended),serverTime:now})
    if((row?.device??null)!==a.previous)return invalid(409)
    const changed=row?
      await db.prepare('UPDATE quota_feeds SET device=?, paired_at=?, received_at=0, requested_at=0, payload=? WHERE owner=? AND device=?')
        .bind(a.device,now,'{}',owner,row.device).run():
      await db.prepare('INSERT INTO quota_feeds (owner,device,paired_at) VALUES (?,?,?) ON CONFLICT(owner) DO NOTHING')
        .bind(owner,a.device,now).run()
    if(changed.meta.changes!==1)return invalid(409)
    return reply({feed:emptyFeed(a.device,now),serverTime:now})
  }
  if(a.action==='disconnect'){
    const removed=await db.prepare('DELETE FROM quota_feeds WHERE owner=? AND device=?').bind(owner,a.device).run()
    if(!removed.meta.changes)return invalid(409)
    return reply({feed:null,serverTime:now})
  }
  const row=await get()
  if(!row||row.device!==a.device)return invalid(409)
  const feed=unwrap(row,extended||a.action==='push')
  if(a.action==='refresh'){
    if(now-Math.max(row.requested_at,row.received_at)>=POKE_GAP){
      await db.prepare('UPDATE quota_feeds SET requested_at=? WHERE owner=? AND device=? AND requested_at=?')
        .bind(now,owner,a.device,row.requested_at).run()
      feed.requestedAt=now
    }
    return reply({feed,serverTime:now})
  }
  if(now-row.received_at<5000)return invalid(429)
  const history=resetHistory(JSON.parse(row.payload).history)
  const next=acceptReport(feed,a.report,now,history)
  next.insights=accumulate(feed,next,a.extra,now,isResetEstimate)
  const payload=JSON.stringify({insights:next.insights,codex:next.codex,gemini:next.gemini,events:next.events,history:[...history.values()].slice(-96)})
  const result=await db.prepare('UPDATE quota_feeds SET received_at=?,payload=? WHERE owner=? AND device=? AND received_at=?')
    .bind(now,payload,owner,a.device,row.received_at).run()
  if(!result.meta.changes)return invalid(409)
  onSample?.(owner,feed,next)
  return reply({ok:true,receivedAt:now})
}
