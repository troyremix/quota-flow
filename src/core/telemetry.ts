import {z} from 'zod'
import {providersLive,type LiveProvider} from './liveLabels'
import type {LiveFeed} from './live'

const stamp=z.number().int().nonnegative().max(4102444800000)
const percent=z.number().min(0).max(100)
const slug=z.string().regex(/^(?!sk-)[a-z0-9][a-z0-9._:+-]{0,95}$/i)
const display=z.string().trim().min(1).max(110).regex(/^[\p{L}\p{M}\p{N} ._()':+/\[\]–—-]+$/u)
const item=z.strictObject({
  id:slug,name:display,primary:z.boolean(),
  efforts:z.array(z.string().regex(/^[a-z_]{1,20}$/)).max(12),
})
export type ModelItem=z.infer<typeof item>
const record=z.strictObject({key:z.string().regex(/^[0-9a-f]{32}$/),at:stamp})
const scan=z.strictObject({
  catalog:z.strictObject({status:z.enum(['ok','error','login']),items:z.array(item).max(128)})
    .refine(c=>(c.status==='ok')===(c.items.length>0)&&new Set(c.items.map(i=>i.id)).size===c.items.length).nullable(),
  activity:z.strictObject({status:z.enum(['ok','error']),entries:z.array(record).max(80)}).nullable(),
})
export const extraSchema=z.strictObject({version:z.literal(2),auto:z.boolean(),codex:scan,gemini:scan})
  .refine(r=>r.auto||providersLive.every(p=>r[p].activity===null))
export type Extra=z.infer<typeof extraSchema>

const modelRow=item.extend({first:stamp,added:z.boolean()})
const departed=z.strictObject({id:slug,name:display,first:stamp,added:z.boolean().optional(),absent:stamp,confirmed:z.boolean()})
const catalog=z.strictObject({
  at:stamp,state:z.enum(['ok','login','error','unknown']),items:z.array(modelRow).max(128),
  absent:z.array(departed).max(128),activityAt:stamp,activityError:z.boolean(),
})
export type Catalog=z.infer<typeof catalog>
const series=z.strictObject({
  provider:z.enum(providersLive),group:slug,id:slug,minutes:z.number().int().positive().nullable(),
  // Last measured balance per half hour, then completed cycles with
  // [reset time, last reliable balance or null, observed depleted].
  points:z.array(z.tuple([stamp,percent])).max(98),
  cycles:z.array(z.tuple([stamp,percent.nullable(),z.boolean()])).max(190),
  deadline:stamp.nullable(),drained:z.boolean(),seenAt:stamp,
})
export type QuotaSeries=z.infer<typeof series>
export const insightSchema=z.strictObject({
  assistant:z.union([z.literal(1),z.literal(2)]),auto:z.boolean(),
  codex:catalog,gemini:catalog,series:z.array(series).max(48),
  sessions:z.array(record.extend({provider:z.enum(providersLive)})).max(500),
})
export type Insights=z.infer<typeof insightSchema>
const day=86400000
export function emptyCatalog():Catalog{
  return {at:0,state:'unknown',items:[],absent:[],activityAt:0,activityError:false}
}
export function newInsights():Insights{
  return {assistant:1,auto:false,codex:emptyCatalog(),gemini:emptyCatalog(),series:[],sessions:[]}
}
export function family(provider:LiveProvider,m:Pick<ModelItem,'id'|'name'>){
  const match=provider==='gemini'&&m.id.match(/^(.+)-(low|medium|high|xhigh|max|extra|minimal|none)$/i)
  const label=match&&m.name.match(/^(.+?)\s+\((low|medium|high|xhigh|max|extra|minimal|none)\)$/i)
  if(!match||!label||match[2].toLowerCase()!==label[2].toLowerCase())return {key:m.id,title:m.name,level:''}
  return {key:match[1],title:label[1],level:label[2]}
}

export const NEW_FOR=7*day
// Only a successful catalog scan can start a background lookup. A new
// reasoning effort for an existing model does not invalidate the tables.
export function catalogChange(before:LiveFeed|null,after:LiveFeed|null){
  if(after?.insights?.assistant!==2)return 'none'
  let scanned=false
  for(const p of providersLive){
    const next=after.insights[p],prev=before?.insights?.[p]
    if(next.state!=='ok'||!next.at||next.at===prev?.at)continue
    scanned=true
    const known=new Set(prev?.items.map(item=>family(p,item).key))
    if(next.items.some(item=>!known.has(family(p,item).key)))return 'added'
  }
  return scanned?'scan':'none'
}
export function modelGroups(provider:LiveProvider,c:Catalog,now:number){
  type Group={key:string;title:string;variants:Catalog['items'];first:number;added:boolean;primary:boolean}
  const grouped=new Map<string,Group>()
  for(const m of c.items){
    const {key,title}=family(provider,m)
    const group=grouped.get(key)??{key,title,variants:[],first:m.first,added:m.added,primary:false}
    group.first=Math.min(m.first,group.first)
    group.added=group.added&&m.added&&now-m.first<NEW_FOR
    group.primary=group.primary||m.primary
    group.variants.push(m)
    grouped.set(key,group)
  }
  return [...grouped.values()].sort((a,b)=>Number(b.added)-Number(a.added)||Number(b.primary)-Number(a.primary))
}

export function updateCatalog(old:Catalog,input:Extra['codex']['catalog'],now:number,provider:LiveProvider):Catalog{
  if(!input)return old
  if(input.status!=='ok')return {...old,state:input.status}
  const seen=new Map([...old.absent,...old.items].map(m=>[m.id,m]))
  const available=new Set(input.items.map(m=>m.id))
  const absent:Catalog['absent']=[]
  for(const m of old.items)if(!available.has(m.id)){
    absent.push({id:m.id,name:m.name,first:m.first,added:m.added,absent:now,confirmed:false})
  }
  for(const m of old.absent)if(!available.has(m.id))absent.push({...m,confirmed:true})
  // A new effort under an existing model is a new variant, not a new model.
  const previousFamilies=new Map<string,{first:number;added?:boolean}>()
  for(const m of seen.values()){
    const key=family(provider,m).key
    if(m.first<(previousFamilies.get(key)?.first??Infinity))previousFamilies.set(key,m)
  }
  const items=input.items.map(m=>{
    const known=seen.get(m.id)??previousFamilies.get(family(provider,m).key)
    return {...m,first:known?.first??now,added:known?!!known.added:old.at>0}
  })
  return {...old,state:'ok',at:now,items,absent:absent.slice(0,128)}
}

const sameSlot=(a:{group:string;id:string},b:{group:string;id:string})=>a.group===b.group&&a.id===b.id
// All sampling timestamps are server receipt times. No timer fabricates a reset.
export function accumulate(before:LiveFeed,after:LiveFeed,extra:Extra|undefined,now:number,
  estimated:(w:NonNullable<LiveFeed['codex']>['windows'][number],at:number)=>boolean):Insights{
  const prev=before.insights??newInsights()
  const sessions=new Map(prev.sessions.map(s=>[s.provider+s.key,s]))
  const result:Insights={...prev,assistant:extra?2:1,auto:!!extra?.auto,
    series:prev.series.filter(s=>now-s.seenAt<31*day)}
  for(const p of providersLive){
    const snapshot=after[p]
    if(!snapshot||snapshot.status!=='ok'){
      if(snapshot?.status==='login'||snapshot?.status==='account')result[p]={...prev[p],state:'login'}
      continue
    }
    if(extra){
      const scan=extra[p]
      result[p]=updateCatalog(prev[p],scan.catalog,now,p)
      if(extra.auto&&scan.activity){
        const ok=scan.activity.status==='ok'
        if(ok)for(const s of scan.activity.entries){
          const key=p+s.key
          if(s.at<=now+60000&&s.at>=now-90*day&&s.at>(sessions.get(key)?.at??0))sessions.set(key,{...s,provider:p})
        }
        result[p]={...result[p],activityAt:ok?now:result[p].activityAt,activityError:!ok}
      }
    }
    for(const w of snapshot.windows){
      if(w.left===null||w.next!==null&&w.next<=now)continue
      const previous=result.series.find(s=>s.provider===p&&sameSlot(s,w)&&s.minutes===w.minutes)
      const s:QuotaSeries=previous?{...previous,seenAt:now,cycles:previous.cycles.filter(c=>now-c[0]<=31*day),
        points:previous.points.filter(pt=>now-pt[0]<=2*day)}:
        {provider:p,group:w.group,id:w.id,minutes:w.minutes,points:[],cycles:[],deadline:null,drained:false,seenAt:now}
      const last=s.points.at(-1)
      if(s.deadline!==null&&s.deadline<=now&&w.next!==null&&w.next>s.deadline+1000){
        const deadline=s.deadline
        if(after.events.some(e=>e.provider===p&&sameSlot(e,w)&&e.at===deadline)){
          // Missing the final 3 minutes means we cannot measure the ending balance.
          const end=last&&last[0]<=deadline&&deadline-last[0]<=180000?last[1]:null
          s.cycles.push([deadline,end,s.drained])
          s.cycles=s.cycles.slice(-190)
        }
        s.drained=false
      }
      if(estimated(w,now)){s.deadline=null;s.drained=false}
      else if(w.next!==null)s.deadline=w.next
      if(w.left===0&&s.deadline!==null&&now<s.deadline)s.drained=true
      if(last&&Math.floor(last[0]/1800000)===Math.floor(now/1800000))s.points.pop()
      s.points.push([now,w.left])
      result.series=result.series.filter(x=>x!==previous)
      result.series.push(s)
    }
  }
  result.series=result.series.slice(-48)
  result.sessions=[...sessions.values()].filter(s=>now-s.at<=90*day).sort((a,b)=>b.at-a.at).slice(0,500)
  return result
}

export function summarize(s:QuotaSeries,now:number,days:number,from=now-days*day){
  const cycles=s.cycles.filter(v=>v[0]>=from&&v[0]<=now)
  const valid=cycles.flatMap(([at,left])=>left===null?[]:[{at,left}])
  const remaining=valid.length?valid.reduce((n,x)=>n+x.left,0)/valid.length:null
  return {valid,remaining,missing:cycles.length-valid.length,exhausted:cycles.filter(c=>c[2]).length,
    used:remaining===null?null:100-remaining}
}
