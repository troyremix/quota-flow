import {z} from 'zod'

import {providersLive} from './liveLabels'
export * from './liveLabels'
export const deviceSchema=z.string().regex(/^[0-9a-f]{32}$/)
const epoch=z.number().int().nonnegative().max(4102444800000)
const group=z.string().regex(/^(codex|spark|review|gemini|third-party|extra([1-9]|1\d|2[0-4]))$/)
const slot=z.string().regex(/^(primary|secondary|m[1-9]\d{0,5}|limit([1-9]|1\d|2[0-4]))$/)
export const windowSchema=z.strictObject({
  group,id:slot,minutes:z.number().int().min(1).max(525600).nullable(),
  left:z.number().min(0).max(100).nullable(),
  amount:z.number().min(0).max(1e15).nullable(),next:epoch.nullable(),
})
const status=z.enum(['ok','missing','login','timeout','unavailable','failed','format','busy'])
const readingShape={
  status,allowed:z.boolean().nullable(),resetCredits:z.number().int().min(0).max(1e6).nullable(),
}
const reading=z.strictObject({...readingShape,windows:z.array(windowSchema).max(24)})
  .refine(r=>r.status==='ok'?r.windows.length>0:r.windows.length===0)
  .refine(r=>r.windows.every(w=>w.amount!==null||w.left!==null))
  .refine(r=>new Set(r.windows.map(slotKey)).size===r.windows.length)
const validGroups=(v:z.infer<typeof reading>,other:string[])=>v.windows.every(w=>!other.includes(w.group))
export const reportSchema=z.strictObject({
  codex:reading.refine(v=>validGroups(v,['gemini','third-party'])),
  gemini:reading.refine(v=>validGroups(v,['codex','review','spark'])),
})
const storedWindow=windowSchema.extend({resets:z.number().int().nonnegative()})
const snapshot=z.strictObject({...readingShape,windows:z.array(storedWindow).max(24),at:epoch})
export const feedSchema=z.strictObject({
  device:deviceSchema,pairedAt:epoch,receivedAt:epoch,requestedAt:epoch,
  codex:snapshot.nullable(),gemini:snapshot.nullable(),
  events:z.array(z.strictObject({provider:z.enum(providersLive),group,id:slot,at:epoch,before:z.number().min(0).max(100).nullable()})).max(250),
})
export const liveResponse=z.strictObject({feed:feedSchema.nullable(),serverTime:epoch})
export type LiveFeed=z.infer<typeof feedSchema>
export type QuotaReport=z.infer<typeof reportSchema>
export type LiveWindow=z.infer<typeof storedWindow>
export type Snapshot=z.infer<typeof snapshot>
export type LiveStatus=Snapshot['status']
export const LIFETIME=3*60000
export const POKE_GAP=15000
export function slotKey(w:{group:string;id:string}){return w.group+'_'+w.id}
export function emptyFeed(device:string,at:number):LiveFeed{
  return {device,pairedAt:at,receivedAt:0,requestedAt:0,codex:null,gemini:null,events:[]}
}

export function acceptReport(feed:LiveFeed,report:QuotaReport,now:number):LiveFeed{
  const next={...feed,receivedAt:now,events:[...feed.events]}
  for(const provider of providersLive){
    const prev=feed[provider]
    const value=report[provider]
    if(value.status!=='ok'){
      next[provider]=prev?{...prev,status:value.status}:{...value,windows:[],at:0}
      continue
    }
    const windows=value.windows.map(w=>{
      const old=prev?.windows.find(x=>slotKey(x)===slotKey(w))
      // Only count an observed transition, never extrapolate missed cycles
      // or fabricate a full balance when a timer reaches zero.
      const observed=old && old.next!==null && old.next>prev!.at && old.next<=now &&
        w.next!==null && w.next>now && w.next>old.next+1000
      if(observed)next.events.unshift({provider,group:w.group,id:w.id,at:old.next!,before:old.left})
      return {...w,resets:(old?.resets??0)+(observed?1:0)}
    })
    next[provider]={...value,windows,at:now}
  }
  next.events=next.events.sort((a,b)=>b.at-a.at).slice(0,250)
  return next
}

export const isExpired=(w:LiveWindow,now:number)=>w.next!==null && w.next<=now
export const isRecent=(s:Snapshot,now:number)=>s.status==='ok'&&s.at>0&&now-s.at<=LIFETIME
export function groupViews(s:Snapshot,now:number){
  return Array.from(new Set(s.windows.map(w=>w.group))).map(id=>{
    const windows=s.windows.filter(w=>w.group===id).sort((a,b)=>(a.minutes??Infinity)-(b.minutes??Infinity))
    const rates=windows.filter(w=>w.left!==null).map(w=>w.left!)
    const exhausted=windows.some(w=>w.left===0||w.amount===0)
    const valid=isRecent(s,now)&&!windows.some(w=>isExpired(w,now))
    const blocked=s.allowed===false && id==='codex'
    const available=valid&&!blocked&&!exhausted
    const remaining=rates.length?Math.min(...rates):null
    return {id,windows,valid,available,remaining,blocked}
  }).sort((a,b)=>Number(b.available)-Number(a.available)||Number(b.valid)-Number(a.valid)||
    Number(['gemini','codex'].includes(b.id))-Number(['gemini','codex'].includes(a.id)))
}
