import {z} from 'zod'
import {groupName,isResetEstimate,providerName,providersLive,slotKey,windowName,type LiveFeed} from './live'
import {modelGroups} from './telemetry'

export const alertTypes={
  low:'剩余 15% 或更少',
  empty:'额度耗尽',
  soon:'重置前 30 分钟仍有余额',
  reset:'已确认重置',
  model:'账号新增可选模型',
}
export type AlertType=keyof typeof alertTypes
export const alertPreferences=z.strictObject({
  low:z.boolean(),empty:z.boolean(),soon:z.boolean(),reset:z.boolean(),model:z.boolean(),
  quiet:z.boolean(),from:z.number().int().min(0).max(23),to:z.number().int().min(0).max(23),
  zone:z.string().min(1).max(80).refine(value=>{
    try{new Intl.DateTimeFormat('en',{timeZone:value});return true}catch{return false}
  }),
}).refine(p=>!p.quiet||p.from!==p.to)
export type AlertPreferences=z.infer<typeof alertPreferences>
export const defaultAlerts=():AlertPreferences=>({
  low:false,empty:true,soon:false,reset:true,model:true,
  quiet:true,from:23,to:8,zone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',
})
export function muted(p:AlertPreferences,now:number){
  if(!p.quiet)return false
  const h=Number(new Intl.DateTimeFormat('en-GB',{hourCycle:'h23',hour:'2-digit',timeZone:p.zone}).format(now))
  return p.from<p.to?h>=p.from&&h<p.to:h>=p.from||h<p.to
}
export type Alert={id:string;kind:AlertType;line:string}
export function alertsFor(before:LiveFeed,after:LiveFeed){
  const events:Alert[]=[]
  const now=after.receivedAt
  for(const provider of providersLive){
    const s=after[provider]
    if(!s||s.status!=='ok'||s.at!==now)continue
    const name=providerName(provider)
    for(const w of s.windows){
      if(w.next!==null&&w.next<=now)continue
      const k=slotKey(w)
      const prev=before[provider]?.windows.find(x=>slotKey(x)===k&&x.minutes===w.minutes)
      const label=[name,w.group===provider?'':groupName(w.group),windowName(w)].filter(Boolean).join(' · ')
      const event=(kind:AlertType,text:string)=>events.push({
        kind,id:[after.pairedAt,provider,k,w.resets,kind].join('/'),line:label+' '+text,
      })
      const balance=w.left!==null?w.left+'%':w.amount+' 次'
      const empty=w.left===0||w.amount===0
      if(prev&&w.resets>prev.resets&&after.events.some(e=>e.provider===provider&&slotKey(e)===k&&now-e.at<1800000))
        event('reset','已重置，剩余 '+balance)
      if(prev&&empty&&prev.amount!==0&&prev.left!==0)event('empty','额度已耗尽')
      if(prev&&!empty&&prev.left!==null&&prev.left>15&&w.left!==null&&w.left<=15)event('low','剩余 '+balance)
      if(!empty&&w.next&&w.next-now<=1800000&&!isResetEstimate(w,s.at))
        event('soon','将在 '+Math.ceil((w.next-now)/60000)+' 分钟后重置，剩余 '+balance)
    }
    const c=after.insights?.[provider]
    if(c?.state==='ok'&&c.at===now&&before.insights?.[provider].at){
      for(const m of modelGroups(provider,c,now))if(m.added&&m.first===now)
        events.push({kind:'model',id:[after.pairedAt,provider,'model',m.key,m.first].join('/'),
          line:(provider==='codex'?'Codex':'Antigravity')+' 新增 '+m.title})
    }
  }
  return events
}
