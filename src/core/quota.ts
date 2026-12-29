import {DateTime} from 'luxon'
import {localZone, round, uid, digit, unitText, type Ledger, type Quota, type Change, type Session, type Period, type Subscription} from './schema'

export const HOUR=3_600_000
export const periodLabels:Record<Period,string>={
  hours:'每隔数小时', day:'每天', week:'每周', month:'每月', once:'仅重置一次', manual:'仅手动',
}
export const scheduleName=(q:Quota)=>q.period==='hours' ? '每 '+q.hours+' 小时' : periodLabels[q.period]
export const dateInput=(t:number)=>DateTime.fromMillis(t).toFormat("yyyy-MM-dd'T'HH:mm")
export const dateValue=(input:string)=>DateTime.fromISO(input).toMillis()
export const startOfDay=(now:number)=>DateTime.fromMillis(now).startOf('day').toMillis()
export const dateStamp=(n:number)=>DateTime.fromMillis(n).toFormat('MM/dd HH:mm')
export const dayName=(n:number)=>DateTime.fromMillis(n).setLocale('zh-CN').toFormat('M月d日 cccc')
export function timeSpent(minutes:number){
  if(minutes<60)return minutes+' 分钟'
  return Math.floor(minutes/60)+' 小时'+(minutes%60?' '+minutes%60+' 分钟':'')
}
export function shortDate(n:number,now:number){
  const t=DateTime.fromMillis(n)
  const d=t.startOf('day').diff(DateTime.fromMillis(now).startOf('day'),'days').days
  return ({0:'今天',1:'明天','-1':'昨天'}[d] || t.toFormat(t.year===new Date(now).getFullYear()?'M/d':'yyyy/M/d'))+' '+t.toFormat('HH:mm')
}
export function countdown(n:number|null,now:number,compact=false){
  if(n===null) return '手动重置'
  const mins=Math.ceil((n-now)/60000)
  if(mins<=0) return '即将重置'
  const d=Math.floor(mins/1440),h=Math.floor(mins/60)%24,m=mins%60
  if(compact) return d ? d+'天'+(h?h+'小时':'') : h ? h+'小时'+(m?m+'分':'') : m+'分钟'
  return d ? d+' 天'+(h?' '+h+' 小时':'') : h ? h+' 小时'+(m?' '+m+' 分':'') : m+' 分钟'
}
export function elapsed(n:number,now:number){
  const min=Math.floor((now-n)/60000)
  return min<1?'刚刚':min<60?min+' 分钟前':min<1440?Math.floor(min/60)+' 小时前':shortDate(n,now)
}
export function nextDefault(period:Period, now:number, hours=5):number|null{
  const d=DateTime.fromMillis(now)
  switch(period){
    case 'hours':
    case 'once':return d.plus({hours}).startOf('minute').toMillis()
    case 'day':return d.plus({days:1}).startOf('day').toMillis()
    case 'week':return d.startOf('week').plus({weeks:1}).toMillis()
    case 'month':return d.startOf('month').plus({months:1}).toMillis()
    case 'manual':return null
  }
}

export function makeQuota(period:Period, now:number, title?:string, hours=5):Quota{
  const next=nextDefault(period,now,hours)
  return {
    id:uid(), title:title || (period==='hours'?hours+' 小时额度': period==='manual'?'可用额度':periodLabels[period]+'额度'),
    unit:'%', cap:100, used:0, measuredAt:now, cycleStart:0, period, hours, next, zone:localZone(), day:new Date(next||now).getDate(), count:0,
  }
}

// Calendar resets respect the subscription's original zone and month day.
// A fixed hours window instead advances by elapsed time even across DST.
export function rollover(q:Quota,now:number){
  const first=q.next
  if(first===null || first>now || q.period==='manual') return null
  if(q.period==='once') return {last:first,next:null,count:1}
  if(q.period==='hours'){
    const span=HOUR*q.hours
    const count=Math.floor((now-first)/span)+1
    return {last:first+(count-1)*span,next:first+count*span,count}
  }
  const start=DateTime.fromMillis(first,{zone:q.zone})
  const end=DateTime.fromMillis(now,{zone:q.zone})
  const step=q.period==='week'?7:1
  const nth=(k:number)=>{
    if(k===0) return first
    if(q.period==='month'){
      const month=start.plus({months:k})
      return month.set({day:Math.min(month.daysInMonth!,q.day)}).toMillis()
    }
    return start.plus({days:step*k}).toMillis()
  }
  let k=q.period==='month' ? (end.year-start.year)*12+end.month-start.month : Math.floor(end.startOf('day').diff(start.startOf('day'),'days').days/step)
  if(nth(k)>now) k--
  return {last:nth(k),next:nth(k+1),count:k+1}
}

export function sessionCounts(session:Session,q:Quota){
  return session.at>=q.cycleStart && session.at>q.measuredAt
}

export function actual(q:Quota,sessions:Session[],until=Infinity){
  let value=q.used
  for(const s of sessions){
    if(s.at>until || !sessionCounts(s,q)) continue
    const entry=s.amounts.find(a=>a.id===q.id&&a.unit===q.unit)
    if(entry) value+=entry.amount
  }
  return round(value)
}

export function usageChange(subId:string, q:Quota,kind:Change['kind'],before:number,after:number,at:number,count=0):Change{
  return {id:uid(),subId,quotaId:q.id,quotaName:q.title,at,kind,before,after,unit:q.unit,count,
    interval:kind==='auto'&&q.period==='hours'?q.hours:0}
}

// Reconcile on open, focus, before writes and at each boundary. Collapsing a long
// absence into a single range keeps storage bounded while preserving reset totals.
export function reconcile(data:Ledger,now:number):Ledger{
  const changes:Change[]=[]
  const subs=data.subs.map(s=>{
    if(s.paused || !s.quotas.some(q=>q.next!==null && q.next<=now)) return s
    const quotas=s.quotas.map(q=>{
      const change=rollover(q,now)
      if(!change) return q
      changes.push(usageChange(s.id,q,'auto',actual(q,data.sessions,q.next!-1),0,change.last,change.count))
      return {...q,next:change.next,count:q.count+change.count,used:0,cycleStart:change.last,measuredAt:change.last-1}
    })
    return {...s,quotas}
  })
  if(!changes.length) return data
  return {...data,subs,changes:[...changes,...data.changes].sort((a,b)=>b.at-a.at).slice(0,20000)}
}

export function resetsSince(changes:Change[],from:number){
  return changes.reduce((sum,x)=>{
    if(x.at<from || x.count===0) return sum
    if(x.interval) return sum+Math.min(x.count,1+Math.floor((x.at-from)/(x.interval*HOUR)))
    return sum+1
  },0)
}

export function getView(q:Quota,sessions:Session[]){
  const used=actual(q,sessions)
  const left=Math.max(0,round(q.cap-used))
  return {q,used,left,ratio:Math.min(100,100*used/q.cap),remaining:left*100/q.cap}
}
// Each window is budgeted in its own units. A weekly percentage is not
// interchangeable with a short-window percentage or a request count.
export function pace(view:ReturnType<typeof getView>,now:number){
  const {q,left}=view
  if(q.next===null || q.next<=now || left<=0)return ''
  const hours=(q.next-now)/HOUR
  const unit=q.unit==='%'?'个百分点':q.unit
  if(hours<=1)return '重置前还可用 '+unitText(left,q.unit)
  const daily=hours>=24
  const rate=left/(daily?hours/24:hours)
  const interval=daily?'天':'小时'
  if(['次','条','tokens'].includes(unit) && Number.isInteger(left)){
    if(rate<1)return '按剩余时间均分，约每 '+digit(Math.round(10/rate)/10)+' '+interval+'可用 1 '+unit
    if(!Number.isInteger(rate))return '按剩余时间均分，每'+interval+'约 '+digit(Math.floor(rate))+'–'+digit(Math.ceil(rate))+' '+unit
  }
  const amount=rate<0.01?'不到 0.01':'约 '+digit(Math.round(rate*100)/100)
  return '按剩余时间均分，每'+interval+amount+' '+unit
}

export function lastUpdate(q:Quota,sessions:Session[]){
  return sessions.reduce((at,s)=>s.at>at && s.amounts.some(a=>a.id===q.id && a.unit===q.unit && a.amount>0)?s.at:at,Math.max(q.measuredAt,q.cycleStart))
}

export function overview(sub:Subscription,sessions:Session[]){
  const windows=sub.quotas.map(q=>getView(q,sessions)).sort((a,b)=>b.ratio-a.ratio || (a.q.next??Infinity)-(b.q.next??Infinity))
  const primary=windows[0]
  const nearest=[...windows].sort((a,b)=>(a.q.next??Infinity)-(b.q.next??Infinity))[0]
  // A short timer is misleading when a different, longer limit is almost spent.
  const constrained=windows.find(w=>w.remaining<=15 && (w.q.next??Infinity)>(nearest.q.next??Infinity))
  const updatedAt=Math.min(lastUpdate(nearest.q,sessions),lastUpdate(primary.q,sessions))
  return {sub,windows,primary,nearest,constrained,updatedAt,remaining:primary.remaining,count:windows.reduce((sum,w)=>sum+w.q.count,0)}
}
export type View=ReturnType<typeof overview>
export function analyze(data:Ledger,now:number){
  const grouped=new Map<string,Session[]>()
  for(const row of data.sessions){
    const list=grouped.get(row.subId)
    if(list)list.push(row)
    else grouped.set(row.subId,[row])
  }
  const views=data.subs.map(s=>overview(s,grouped.get(s.id)??[]))
  const active=views.filter(v=>!v.sub.paused)
  const available=active.filter(v=>v.primary.left>0)
  const priority=[...available].sort((a,b)=>
    Number(!!a.constrained)-Number(!!b.constrained)||
    (a.nearest.q.next??Infinity)-(b.nearest.q.next??Infinity)||b.remaining-a.remaining
  )[0]
  const average=active.length?active.reduce((sum,v)=>sum+v.remaining,0)/active.length:null
  const today=resetsSince(data.changes,startOfDay(now))
  const warning=active.filter(v=>v.remaining<=15 || (v.nearest.q.next!==null&&v.nearest.q.next-now<=2*HOUR))
  return {views,active,available,priority,average,today,warning}
}
export function replaceSubscription(data:Ledger,sub:Subscription,changes:Change[]=[]):Ledger{
  const exists=data.subs.some(s=>s.id===sub.id)
  return {...data,subs:exists?data.subs.map(s=>s.id===sub.id?sub:s):[...data.subs,sub],changes:[...changes,...data.changes].slice(0,20000)}
}

export function resetWindow(data:Ledger, subId:string, quotaId:string, now:number, restart=false){
  const sub=data.subs.find(s=>s.id===subId)!
  const q=sub.quotas.find(q=>q.id===quotaId)!
  const change=usageChange(subId,q,'reset',actual(q,data.sessions),0,now,1)
  const next=restart ? nextDefault(q.period,now,q.hours) : q.next
  const updated={...q,used:0,measuredAt:now,cycleStart:now,next,count:q.count+1}
  if(restart){updated.zone=localZone();updated.day=new Date(next||now).getDate()}
  return replaceSubscription(data,{...sub,quotas:sub.quotas.map(w=>w.id===quotaId?updated:w)},[change])
}

export function activity(sessions:Session[],now:number,days:number){
  const today=DateTime.fromMillis(now).startOf('day')
  const points=Array.from({length:days*2},(_,i)=>{
    const d=today.minus({days:days*2-1-i})
    return {stamp:d.toMillis(),label:d.toFormat('M/d'),count:0,minutes:0}
  })
  const map=new Map(points.map(p=>[p.stamp,p]))
  for(const session of sessions){
    if(session.at<points[0].stamp||session.at>now) continue
    const p=map.get(new Date(session.at).setHours(0,0,0,0))
    if(p){p.count++;p.minutes+=session.minutes}
  }
  const prev=points.splice(0,days)
  return {points,count:points.reduce((n,p)=>n+p.count,0),previous:prev.reduce((n,p)=>n+p.count,0)}
}
