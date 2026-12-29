import {DateTime} from 'luxon'
import {localZone, type Quota, type Ledger, type Subscription, type Change, type Session, type Project, round} from './schema'
import {actual,replaceSubscription,sessionCounts,usageChange} from './quota'

/** Expose the amount shown on screen, including recent sessions. Keep the raw
 * snapshot untouched when merely editing a name or schedule. */
export function draftOf(data:Ledger,sub:Subscription):Subscription{
  return {...sub,quotas:sub.quotas.map(q=>({...q,used:actual(q,data.sessions)}))}
}

export function saveSubscription(data:Ledger, draft:Subscription, at:number, source:'import'|'snapshot'='snapshot', confirmIds:string[]=[],snapshots:Record<string,{at:number;used:number}>={}):Ledger{
  const existing=data.subs.find(s=>s.id===draft.id)
  const changes:Change[]=[]
  const quotas=draft.quotas.map(q=>{
    const old=existing?.quotas.find(w=>w.id===q.id)
    if(old && q.cycleStart!==old.cycleStart)throw new Error('「'+q.title+'」已在编辑期间重置，请重新打开后再填写')
    const nextChanged=old?.next!==q.next
    const oldUsed=old ? actual(old,data.sessions):0
    const update=!old || oldUsed!==q.used || old.unit!==q.unit || old.cap!==q.cap || confirmIds.includes(q.id)
    if(old && update) changes.push(usageChange(draft.id,q,source,oldUsed,q.used,at))
    const result={...q}
    if(nextChanged || !old){
      result.zone=localZone()
      result.day=DateTime.fromMillis(q.next||at).day
    }
    if(update){
      const reading=source==='import'?snapshots[q.id]:undefined
      result.measuredAt=reading?.at??at
      if(reading) result.used=reading.used
    } else if(old){
      result.used=old.used
      result.measuredAt=old.measuredAt
    }
    return result
  })
  return replaceSubscription(data,{...draft,quotas},changes)
}

// Keep historical units and deleted windows when editing only the title or
// notes of a past conversation. A new explicit amount replaces the old one.
export function amountsFor(sub:Subscription,values:Record<string,number>,old?:Session){
  const previous=old?.subId===sub.id?old.amounts:[]
  const amounts=sub.quotas.filter(q=>values[q.id]>0).map(q=>({
    id:q.id,title:q.title,amount:values[q.id],unit:q.unit
  }))
  return [...amounts,...previous.filter(a=>!values[a.id]&&!sub.quotas.some(q=>q.id===a.id&&q.unit===a.unit))]
}

export function saveSession(data:Ledger,session:Session,advance?:number):Ledger{
  const sub=data.subs.find(s=>s.id===session.subId)
  const rest=data.sessions.filter(s=>s.id!==session.id)
  const old=data.sessions.find(s=>s.id===session.id)
  for(const entry of session.amounts){
    const q=sub?.quotas.find(x=>x.id===entry.id)
    if(!q || entry.unit!==q.unit || !sessionCounts(session,q)) continue
    const allowed=round(q.cap-actual(q,rest))
    if(entry.amount>allowed) throw new Error(q.title+' 最多还可记录 '+Math.max(0,allowed)+' '+q.unit)
  }
  const projects=advance===undefined?data.projects:data.projects.map(p=>p.id===session.projectId?{...p,progress:advance,updatedAt:Date.now()}:p)
  const updated=old ? data.sessions.map(s=>s.id===session.id?session:s) : [...rest,session]
  return {...data,sessions:updated.sort((a,b)=>b.at-a.at),projects}
}

export function saveProject(data:Ledger,value:Project){
  return {...data,projects:[value,...data.projects.filter(p=>p.id!==value.id)]}
}

export function setNext(q:Quota,next:number|null){
  return {...q,next,day:new Date(next||Date.now()).getDate(),zone:localZone()}
}
