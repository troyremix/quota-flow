import {DateTime} from 'luxon'
import {groupName,slotKey,windowName} from './live'
import type {LiveLink} from './projection'
import {resetsSince,startOfDay} from './quota'
import type {Ledger,Subscription} from './schema'
import type {QuotaSeries} from './telemetry'

export const fromDay=(now:number,days:number)=>DateTime.fromMillis(now).startOf('day').minus({days:days-1}).toMillis()
export const money=(value:number,currency:string)=>new Intl.NumberFormat('zh-CN',{
  style:'currency',currency,currencyDisplay:'narrowSymbol',
}).format(value)+' '+currency
export function fees(subs:Subscription[]){
  const totals=new Map<string,number>()
  for(const sub of subs)if(sub.price!==null&&!sub.paused){
    totals.set(sub.currency,(totals.get(sub.currency)??0)+sub.price/(sub.billing==='year'?12:1))
  }
  return [...totals].map(([currency,value])=>money(value,currency)).join(' + ')
}
export function sessionSummary(data:Ledger,s:Subscription,now:number,days:number){
  const from=fromDay(now,days),month=DateTime.fromMillis(now).startOf('month').toMillis()
  const all=data.sessions.filter(x=>x.subId===s.id&&x.at<=now)
  const current=all.filter(x=>x.at>=from)
  const byDate=new Set(current.map(x=>startOfDay(x.at)))
  const monthDays=new Set(all.filter(x=>x.at>=month).map(x=>startOfDay(x.at))).size
  const monthly=s.price!==null?s.price/(s.billing==='year'?12:1):null
  const costPerDay=monthly!==null&&monthDays&&!s.paused?monthly/monthDays:null
  return {count:current.length,days:byDate.size,minutes:current.reduce((n,x)=>n+x.minutes,0),monthDays,costPerDay,monthly}
}
export function seriesFor(link:LiveLink,all:QuotaSeries[]){
  const series=all.filter(s=>s.provider===link.provider)
  const latest=link.main?.windows.map(slotKey)??[]
  return series.sort((a,b)=>Number(latest.includes(slotKey(b)))-Number(latest.includes(slotKey(a)))||
    (a.minutes??Infinity)-(b.minutes??Infinity)||a.group.localeCompare(b.group))
    .map(item=>({label:groupName(item.group)+' · '+windowName(item),item}))
}
export function manualStats(data:Ledger,s:Subscription,now:number,days:number){
  const from=fromDay(now,days)
  const log=data.changes.filter(c=>c.subId===s.id&&c.at>=from&&c.at<=now)
  // Auto rollovers can span offline periods and are not balance readings.
  return {resets:resetsSince(log,from),recorded:log.filter(c=>!c.count).length}
}
