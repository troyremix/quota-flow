import {analyze,startOfDay} from './quota'
import {localZone,round,type Ledger,type Session,type PlanInfo,type Quota,type Subscription} from './schema'
import {groupName,groupViews,isResetEstimate,providersLive,providerName,slotKey,windowName,type LiveFeed,type LiveProvider,type LiveWindow,type Snapshot} from './live'

type Group=ReturnType<typeof groupViews>[number]
export type LiveLink={
  sub:Subscription;source?:Subscription;provider:LiveProvider;snapshot:Snapshot|null
  groups:Group[];main?:Group;count:number
}
export type Links=Map<string,LiveLink>
export type Scheduled={sub:Subscription;id:string;name:string;remaining:number|null;amount:number|null;next:number|null}
const keyFor=(provider:LiveProvider,w:LiveWindow)=>'qf_'+provider+'_'+slotKey(w)

// Untouched automatic rows are projections. An explicit edit creates a
// normal ledger entry with the same ID, so later scans never duplicate it.
const generated=new WeakMap<Session,Session|null>()
export const isAutomatic=(s:Session)=>/^qf_auto_(codex|gemini)_[0-9a-f]{32}$/.test(s.id)
export function removeSession(data:Ledger,s:Session):Ledger{
  const sessions=data.sessions.filter(x=>x.id!==s.id)
  if(!isAutomatic(s))return {...data,sessions}
  return {...data,sessions,dismissedSessions:[...new Set([s.id,...(data.dismissedSessions??[])])].slice(0,3000)}
}
function automaticSessions(base:Ledger,feed:LiveFeed,links:Links){
  if(!feed.insights?.sessions.length)return base.sessions
  const rows=new Map(base.sessions.map(s=>[s.id,s]))
  const hidden=new Set(base.dismissedSessions)
  const plans=new Map([...links.values()].map(l=>[l.provider,l.sub]))
  for(const entry of feed.insights.sessions){
    const {provider,key,at}=entry
    const id='qf_auto_'+provider+'_'+key
    const plan=plans.get(provider)
    if(hidden.has(id)||!plan)continue
    const stored=rows.get(id)
    if(stored&&(stored.at>=at||stored.amounts.length))continue
    const session:Session=stored?{...stored,at}:{
      id,at,subId:plan.id,subName:plan.name,provider,projectId:null,projectName:'',
      title:(provider==='codex'?'Codex':'Antigravity')+' 会话 · '+key.slice(0,6).toUpperCase(),
      note:'',link:'',minutes:0,amounts:[],
    }
    generated.set(session,stored??null)
    rows.set(id,session)
  }
  return [...rows.values()].sort((a,b)=>b.at-a.at)
}

// A desktop reading is a view, never a mutation of the personal ledger.
// A unique, already-tracked subscription keeps its name, price and session
// links. Ambiguous accounts are never silently associated.
export function projectFeed(base:Ledger,feed:LiveFeed|null,now:number,online=true){
  const links:Links=new Map()
  if(!feed)return {data:base,links}
  const subs=[...base.subs]
  for(const provider of providersLive){
    const snapshot=feed[provider]
    const matches=base.subs.filter(s=>s.provider===provider&&!s.paused)
    const source=matches.length===1?matches[0]:undefined
    let id='qf_live_'+provider
    while(base.subs.some(s=>s.id===id))id+='_'
    const sub:Subscription=source?{...source,quotas:[]}:{
      id,provider,name:providerName(provider),plan:provider==='codex'?'ChatGPT':'Antigravity',
      price:null,currency:'USD',billing:'month',paused:false,createdAt:feed.pairedAt,quotas:[],
      ...base.livePlans?.[provider],
    }
    const groups=snapshot?groupViews(snapshot,now).map(g=>online?g:{...g,available:false,valid:false}):[]
    // Always display the named product first. An unused third-party bucket
    // must not hide a depleted Gemini or general-purpose Codex bucket.
    const main=groups.find(g=>g.id===provider)??groups[0]
    const active=new Set(snapshot?.windows.map(slotKey))
    const absent=feed.events.filter(e=>e.provider===provider&&!active.has(slotKey(e))).length
    const count=(snapshot?.windows.reduce((sum,w)=>sum+w.resets,0)??0)+absent
    links.set(sub.id,{sub,source,provider,snapshot,groups,main,count})
    if(source)subs[subs.indexOf(source)]=sub
    else subs.push(sub)
  }
  return {data:{...base,subs,sessions:automaticSessions(base,feed,links)},links}
}

// These ephemeral objects are never written to IndexedDB, a backup or the
// editable cloud ledger. A restored ledger is independent of the projection.
export function withoutReadings(edited:Ledger,links:Links):Ledger{
  if(!links.size)return edited
  return {...edited,sessions:edited.sessions.flatMap(s=>{
    const prior=generated.get(s)
    return prior===null?[]:[prior??s]
  }),subs:edited.subs.flatMap(s=>{
    const l=links.get(s.id)
    if(!l||s!==l.sub)return [s]
    return l.source?[l.source]:[]
  })}
}

export function savePlan(base:Ledger,link:LiveLink,plan:PlanInfo):Ledger{
  if(link.source)return {...base,subs:base.subs.map(s=>s.id===link.sub.id?{...s,...plan}:s)}
  return {...base,livePlans:{...base.livePlans,[link.provider]:plan}}
}

function scheduledReset(link:LiveLink,w:LiveWindow){
  return link.snapshot&&!isResetEstimate(w,link.snapshot.at)?w.next:null
}

export function asQuota(link:LiveLink,w:LiveWindow):Quota|null{
  if(w.left===null||!link.snapshot)return null
  return {id:keyFor(link.provider,w),title:windowName(w),cap:100,unit:'%',used:round(100-w.left),
    measuredAt:link.snapshot.at,cycleStart:0,next:scheduledReset(link,w),period:'once',hours:1,zone:localZone(),day:1,count:w.resets}
}

export function dashboardStats(data:Ledger,now:number,links:Links,feed:LiveFeed|null){
  const numeric:Subscription[]=[]
  const liveIds=new Set<string>()
  const planned:Scheduled[]=[]
  const plans=data.subs.filter(s=>!s.paused)
  for(const s of data.subs){
    const link=links.get(s.id)
    if(!link){numeric.push(s);continue}
    const {main,groups,provider}=link
    for(const group of groups){
      if(!group.valid)continue
      for(const w of group.windows)planned.push({sub:s,id:keyFor(provider,w),
        name:(groups.length>1?groupName(group.id)+' · ':'')+windowName(w),remaining:w.left,amount:w.amount,next:scheduledReset(link,w)})
    }
    if(!main?.valid||main.blocked||main.windows.some(w=>w.left===null))continue
    const quotas=main.windows.map(w=>asQuota(link,w)!)
    if(main.windows.some(w=>w.amount===0&&w.left!==0))continue
    numeric.push({...s,quotas})
    liveIds.add(s.id)
  }
  const stats=analyze({...data,subs:numeric,
    sessions:data.sessions.filter(s=>!liveIds.has(s.subId)),
    changes:data.changes.filter(c=>!links.has(c.subId))},now)
  const manual=stats.views.filter(v=>!links.has(v.sub.id))
  for(const v of manual){
    if(v.sub.paused)continue
    for(const w of v.windows)planned.push({sub:v.sub,id:w.q.id,name:w.q.title,remaining:w.remaining,amount:null,next:w.q.next})
  }
  planned.sort((a,b)=>(a.next??Infinity)-(b.next??Infinity))
  const linked=[...links.values()]
  const todayEvents=feed?.events.filter(e=>e.at>=startOfDay(now))??[]
  const availableCount=manual.filter(v=>!v.sub.paused&&v.remaining>0).length+linked.filter(l=>l.main?.available).length
  const unknownCount=linked.filter(l=>!l.main?.valid).length
  const totalResets=manual.reduce((sum,v)=>sum+v.count,0)+linked.reduce((sum,l)=>sum+l.count,0)
  const warning=planned.filter(w=>(w.remaining!==null&&w.remaining<=15)||w.amount===0||(w.next!==null&&w.next-now<=2*3600000))
  return {...stats,plans,manual,linked,planned,warning,todayEvents,today:stats.today+todayEvents.length,availableCount,unknownCount,totalResets}
}
