import {DateTime} from 'luxon'
import {HOUR,makeQuota,actual} from './quota'
import type {Quota,Ledger} from './schema'
import {round} from './schema'
import {setNext} from './edit'

export type Reading={used:number, minutes:number|null, next:number|null, name:string, at:number|null}
const asObject=(value:unknown):Record<string,unknown>=>typeof value==='object' && value && !Array.isArray(value) ? value as Record<string,unknown> : {}
const number=(n:unknown)=>typeof n==='number' && Number.isFinite(n) ? n : null
function toTime(value:unknown):number|null{
  if(typeof value==='string' && /^\d+$/.test(value)) value=Number(value)
  const ts=typeof value==='string'?Date.parse(value):typeof value==='number' ? (value<1e11?value*1000:value) : NaN
  return Number.isFinite(ts)&&ts>0&&ts<=4102444800000?Math.round(ts):null
}

function fromJSON(value:unknown):Reading[]{
  const root=asObject(value)
  const event=asObject(root.payload)
  const limits=asObject(event.rate_limits??root.rate_limits??root.rate_limit??root)
  const at=toTime(root.timestamp??root.captured_at)
  const entries=Array.isArray(root.windows)?root.windows.map((w,i)=>[String(i),w] as const)
    : ['primary','secondary','five_hour','seven_day','primary_window','secondary_window'].map(k=>[k,limits[k]] as const)
  const readings:Reading[]=[]
  for (const [key,w] of entries){
    const item=asObject(w)
    const used=number(item.used_percent??item.used_percentage??item.usedPercent??item.utilization)
    if(used===null || used<0 || used>100)continue
    const seconds=number(item.limit_window_seconds)
    const minutes=number(item.window_minutes??item.window_duration_mins??item.windowMinutes)??(seconds?seconds/60:null)??({five_hour:300,seven_day:10080} as Record<string,number>)[key]??null
    const next=toTime(item.resets_at??item.reset_at??item.resetsAt)
    const name=typeof item.name==='string'?item.name.slice(0,64):minutes===10080?'每周额度':minutes===1440?'每日额度':minutes?round(minutes/60)+' 小时额度':readings.length?'第二额度':'当前额度'
    readings.push({used,minutes,next,name,at})
    if(readings.length>=12) break
  }
  return readings
}

function textTime(line:string,now:number):number|null{
  const clock=line.match(/(?:reset(?:s)?|重置|恢复)(?:\s+(?:at|on))?[ :：]*(\d{1,2}):(\d{2})(?:\s+(am|pm))?/i)
  if(!clock) return null
  const hour=Number(clock[1]), minute=Number(clock[2])
  if(hour>23||minute>59) return null
  let t=DateTime.fromMillis(now).set({hour:clock[3]?hour%12+(clock[3].toLowerCase()==='pm'?12:0):hour,minute,second:0,millisecond:0})
  const date=line.match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i)
  if(date){
    const month='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(date[2].toLowerCase())+1
    t=t.set({month,day:Number(date[1])})
    if(!t.isValid) return null
    if(t.toMillis()<now-180*24*HOUR)t=t.plus({years:1})
  } else if(/week|周|7\s*天/i.test(line))return null
  else if(t.toMillis()<now) t=t.plus({days:1})
  return t.toMillis()
}

/** Parse only bounded quota metadata; never store or transmit raw CLI logs. */
export function parseReadings(raw:string,now=Date.now()):Reading[]{
  const text=raw.trim().replace(/\u001b\[[0-9;]*m/g,'')
  if(text.length>12*1024*1024) throw new Error('文件较大，请只复制最后一条额度记录')
  if(!text) return []
  try {return fromJSON(JSON.parse(text))}catch{/* mixed CLI text or JSONL */}
  const lines=text.split(/\r?\n/)
  for(let i=lines.length-1;i>=0;i--){
    if(!lines[i].includes('rate_limits')) continue
    try {
      const readings=fromJSON(JSON.parse(lines[i]))
      if(readings.length) return readings
    }catch{/* skip partial lines */}
  }
  const matches:Reading[]=[]
  let pending=''
  for(const line of lines.slice(0,120)){
    if(line.length>1000) continue
    if(/context(?:\s+window)?|cache(?:d)?\s+tokens?|上下文|缓存|token\s*budget/i.test(line)){
      pending=''
      continue
    }
    const perc=line.match(/(\d+(?:\.\d+)?)\s*[%％]/)
    if(!perc){
      if(/(?:current|limit|本周|当前|额度|weekly)/i.test(line)) pending=line
      continue
    }
    const full=pending+' '+line
    pending=''
    if(!/(?:left|remain|used|usage|已用|已使用|消耗|剩余|可用)/i.test(full)||((full.match(/[%％]/g)||[]).length!==1)) continue
    const v=Number(perc[1])
    if(v>100) continue
    const used=/(?:left|remain|剩余|可用)/i.test(full)?round(100-v):v
    const hours=full.match(/(\d{1,3})\s*(?:h(?:our)?s?\b|小时)/i)
    const weekly=/week|周|7\s*天/i.test(full)
    const minutes=weekly?10080:hours?Number(hours[1])*60:/day|每日|每天/i.test(full)?1440:null
    matches.push({used,minutes,next:textTime(full,now),at:null,name:weekly?'每周额度':hours?hours[1]+' 小时额度':'当前额度'})
    if(matches.length>=12) break
  }
  return matches
}

function duration(q:Quota){
  return q.period==='hours'?q.hours*60:q.period==='day'?1440:q.period==='week'?10080:null
}

export function applyReadings(quotas:Quota[], readings:Reading[],now=Date.now(),data?:Ledger){
  if(!readings.length) throw new Error('未找到用量。请粘贴含“已用”或“剩余”的百分比，或导入支持的 JSON。')
  const result=[...quotas]
  const ids:string[]=[]
  const snapshots:Record<string,{at:number;used:number}>={}
  let skipped=0,added=false
  for(const reading of readings){
    if((reading.next!==null && reading.next<=now) ||
      (reading.at!==null && (reading.at>now+5*60000||reading.at<now-30*24*HOUR))){
      skipped++
      continue
    }
    let i=result.findIndex(q=>!ids.includes(q.id)&&duration(q)===reading.minutes)
    if(i<0 && reading.minutes===null)i=result.findIndex(q=>!ids.includes(q.id))
    if(i<0 && result.length===1 && readings.length===1 && ['once','manual'].includes(result[0].period))i=0
    if(i<0){
      if(result.length>=12) throw new Error('每个订阅最多支持 12 项额度。')
      const h=reading.minutes ? reading.minutes/60:0
      const period=h===168?'week':h===24?'day':Number.isInteger(h)&&h>0&&h<=8760?'hours':reading.next?'once':'manual'
      i=result.length
      result.push(makeQuota(period,now,reading.name,period==='hours'?h:5))
    }
    let q={...result[i],used:round(reading.used*result[i].cap/100)}
    if(reading.at!==null){
      const at=Math.min(now,reading.at)
      const old=data?.subs.flatMap(s=>s.quotas).find(w=>w.id===q.id)
      // A freshly created blank template can receive its first real reading.
      // Never replace a more recent reset or confirmed reading with an older file.
      if(old && (at<old.cycleStart || (at<old.measuredAt && (old.used>0||
        data?.changes.some(c=>c.quotaId===old.id&&c.at>at))))){
        skipped++
        continue
      }
      snapshots[q.id]={at,used:q.used}
      const current=actual({...q,measuredAt:at},data?.sessions??[])
      if(current>q.cap)throw new Error('日志用量与之后记录的消耗合计超出额度，请手动校准。')
      if(current>q.used)added=true
      q.used=current
    }
    if(reading.next!==null) q=setNext({...q,period:q.period==='manual'?'once':q.period},reading.next)
    result[i]=q
    ids.push(q.id)
  }
  if(!ids.length)throw new Error('记录已过期、时间异常或早于上一次校准，请获取最新用量。')
  return {quotas:result,ids,skipped,snapshots,added}
}
