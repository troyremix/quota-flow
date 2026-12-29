import assert from 'node:assert/strict'
import test from 'node:test'
import { DateTime } from 'luxon'
import { activity, actual, analyze, HOUR, makeQuota, getView, overview, reconcile, resetsSince, resetWindow, rollover, timeSpent } from '../src/core/quota'
import { dataSchema, emptyLedger, livePercent, type Session, uid } from '../src/core/schema'
import { amountsFor, draftOf, saveSession, saveSubscription } from '../src/core/edit'
import { sampleData } from '../src/core/demo'
import { preset } from '../src/core/catalog'
import { applyReadings, parseReadings } from '../src/core/importer'

const now=Date.parse('2026-01-10T12:00:00Z')
const q={...makeQuota('hours',now),used:24,next:now+HOUR}
const s={...preset('claude',now),quotas:[q]}
const data={...emptyLedger(),subs:[s]}
const session:Session={id:uid(),subId:s.id,subName:s.name,provider:s.provider,title:'示例',note:'',link:'',at:now+10,minutes:5,projectId:null,projectName:'',amounts:[{id:q.id,title:q.title,amount:10,unit:q.unit}]}

test('at the exact boundary the window resets once, with no repeated rollover on launch',()=>{
  assert.equal(reconcile(data,q.next-1),data)
  const d=reconcile(data,q.next)
  assert.equal(d.subs[0].quotas[0].count,1)
  assert.equal(d.subs[0].quotas[0].next,q.next+5*HOUR)
  assert.equal(d.subs[0].quotas[0].used,0)
  assert.equal(reconcile(d,q.next),d)
})
test('many missed windows collapse without inflating today’s count',()=>{
  const d=reconcile(data,now+1000*HOUR)
  assert.equal(d.subs[0].quotas[0].count,200)
  assert.equal(d.changes.length,1)
  assert.equal(resetsSince(d.changes,now+990*HOUR),2)
})
test('one-off windows stop, manual resets respect the chosen timer',()=>{
  const one={...s,quotas:[{...q,period:'once' as const}]}
  const after=reconcile({...data,subs:[one]},now+HOUR*40)
  assert.equal(after.subs[0].quotas[0].next,null)
  assert.equal(after.subs[0].quotas[0].count,1)
  const manual=resetWindow(data,s.id,q.id,now+1)
  assert.equal(manual.subs[0].quotas[0].next,q.next)
  assert.equal(manual.subs[0].quotas[0].count,1)
  assert.equal(manual.changes[0].before,q.used)
})
test('monthly date clamps in February then returns to the 31st',()=>{
  const jan={...makeQuota('month',now),next:Date.parse('2028-01-31T01:30Z'),zone:'UTC',day:31}
  const step=rollover(jan,jan.next)!
  assert.equal(step.next,Date.parse('2028-02-29T01:30Z'))
  assert.equal(rollover({...jan,next:step.next},step.next!)!.next,Date.parse('2028-03-31T01:30Z'))
  assert.equal(rollover(jan,Date.parse('2028-03-30T09:30Z'))!.count,2)
})
test('daily calendar windows stay at local time across DST',()=>{
  const zone='America/New_York'
  const next=DateTime.fromISO('2026-03-07T08:00',{zone}).toMillis()
  const step=rollover({...makeQuota('day',now),next,zone},next)!
  assert.equal(step.next,next+23*HOUR)
})
test('editing a session reuses its allowance, removing it returns current usage',()=>{
  const d=saveSession(data,session)
  assert.equal(actual(q,d.sessions),34)
  const edited=saveSession(d,{...session,amounts:[{...session.amounts[0],amount:73}]})
  assert.equal(actual(q,edited.sessions),97)
  assert.equal(edited.sessions.length,1)
  assert.equal(actual(q,[]),24)
  assert.throws(()=>saveSession(edited,{...session,id:uid()}))
})
test('a calibration absorbs earlier sessions, editing a name does not',()=>{
  const d=saveSession(data,session)
  const draft=draftOf(d,s)
  const renamed=saveSubscription(d,{...draft,name:'Claude Max'},now+150)
  assert.equal(actual(renamed.subs[0].quotas[0],[]),24)
  const calibrated=saveSubscription(d,draft,now+200,'snapshot',[q.id])
  const window=calibrated.subs[0].quotas[0]
  assert.equal(actual(window,d.sessions),34)
  assert.equal(actual(window,[]),34)
  assert.equal(actual(window,[{...session,at:now+250}]),44)
})
test('session at new cycle start is counted, stale sessions are ignored',()=>{
  const updated=reconcile(data,now+HOUR)
  const active=updated.subs[0].quotas[0]
  assert.equal(actual(active,[session,{...session,at:q.next}]),10)
})
test('the tightest window determines availability while paused plans stay out of counts',()=>{
  const blocked={...s,quotas:[q,{...makeQuota('week',now),used:100}]}
  assert.equal(overview(blocked,[]).remaining,0)
  assert.equal(analyze({...data,subs:[blocked]},now).available.length,0)
  assert.equal(analyze({...data,subs:[{...s,paused:true}]},now).active.length,0)
})
test('the demo validates and chart groups real local calendar days',()=>{
  const demo=dataSchema.parse(sampleData(now))
  const stats=analyze(demo,now)
  assert.equal(stats.available.length,6)
  assert.equal(stats.today,3)
  assert.equal(stats.views[0].sub.name,'Claude Code')
  assert.equal(activity(demo.sessions,now,7).count,45)
})
test('only supported log metadata is captured, amounts can be expressed as remaining',()=>{
  const read=parseReadings('5h limit: 72% left\nWeekly limit: 37% used',now)
  assert.deepEqual(read.map(r=>r.used),[28,37])
  const result=applyReadings([q],read,now)
  assert.equal(result.quotas[1].period,'week')
  const line=JSON.stringify({payload:{type:'token_count',rate_limits:{primary:{used_percent:11,window_minutes:300,resets_at:(now+HOUR)/1000}}}})
  const last=parseReadings(line+'\n'+line.replace('11,','43,')+'\n{"ignore":"hello"}',now)
  assert.equal(last[0].used,43)
  assert.equal(last[0].next,now+HOUR)
  assert.equal(parseReadings('{"rate_limits":{"five_hour":{"used_percentage":8}}}')[0].used,8)
  assert.throws(()=>applyReadings([q],last,now+HOUR*2))
})
test('invalid values, duplicate records and unsafe links are rejected',()=>{
  assert.equal(dataSchema.safeParse({...data,subs:[s,s]}).success,false)
  assert.equal(dataSchema.safeParse({...data,subs:[{...s,quotas:[{...q,cap:0}]}]}).success,false)
  assert.equal(dataSchema.safeParse({...data,sessions:[{...session,link:'javascript:alert(1)'}]}).success,false)
})

test('a nearly empty longer window and the next reset remain independent',()=>{
  const week={...makeQuota('week',now),used:98,next:now+90*HOUR}
  const limited={...s,quotas:[q,week]}
  const other=preset('gemini',now)
  other.quotas[0].next=now+HOUR*5
  const stats=analyze({...data,subs:[limited,other]},now)
  assert.deepEqual(stats.available.map(x=>x.sub.id),[s.id,other.id])
  assert.equal(stats.views[0].constrained?.q.id,week.id)
  assert.equal(stats.views[0].remaining,2)
  assert.equal(stats.views[0].nearest.q.id,q.id)
  assert.equal(stats.views[0].primary.q.id,week.id)
  assert.equal(analyze({...data,subs:[limited]},now).warning[0].sub.id,s.id)
})
test('window values stay in their own units with no service ordering or usage recommendations',()=>{
  assert.equal(getView({...q,used:40,next:now+2*HOUR},[]).remaining,60)
  const fixed=getView({...q,cap:300,unit:'条',used:150,next:now+72*HOUR},[])
  assert.equal(fixed.left,150)
  assert.equal(fixed.ratio,50)
  assert.equal(getView(q,[]).left,76)
  assert.equal(getView({...q,unit:'次',used:95,next:now+2*HOUR},[]).left,5)
  assert.equal(getView({...q,unit:'条',used:98,next:now+96*HOUR},[]).left,2)
  assert.equal(getView({...q,next:null},[]).q.next,null)
  assert.equal(getView({...q,used:100},[]).left,0)
  assert.equal('priority' in analyze(data,now),false)
})

test('an editor left open over a reset cannot overwrite the new allowance',()=>{
  const stale=draftOf(data,s)
  const updated=reconcile(data,q.next)
  assert.throws(()=>saveSubscription(updated,stale,q.next+100),/编辑期间重置/)
  assert.equal(actual(updated.subs[0].quotas[0],updated.sessions),0)
})

test('CLI context and cache percentages cannot masquerade as subscription usage',()=>{
  const status='Context window: 76% left (10K used)\nCached tokens: 94% used\n5h limit: 46% left\nWeekly limit: 83% left'
  const rows=parseReadings(status,now)
  assert.deepEqual(rows.map(x=>[x.minutes,x.used]),[[300,54],[10080,17]])
  assert.deepEqual(parseReadings('上下文窗口 已使用 73%\n本地缓存剩余 24%',now),[])
  assert.equal(parseReadings('Weekly limit: 42% used (resets 23:10)',now)[0].next,null)
  assert.equal(parseReadings('{"rate_limit":{"primary_window":{"used_percent":22,"limit_window_seconds":18000}}}',now)[0].minutes,300)
  assert.equal(parseReadings('{"five_hour":{"utilization":9.5}}',now)[0].used,9.5)
})
test('a timestamped reading absorbs prior usage and preserves removable session deltas since capture',()=>{
  const d=saveSession(data,session)
  const draft=draftOf(d,s)
  const reading={name:q.title,used:30,at:now+5,minutes:300,next:q.next}
  const r=applyReadings(draft.quotas,[reading],now+150,d)
  assert.equal(r.added,true)
  assert.equal(r.quotas[0].used,40)
  const result=saveSubscription(d,{...draft,quotas:r.quotas},now+150,'import',r.ids,r.snapshots)
  const window=result.subs[0].quotas[0]
  assert.equal(window.measuredAt,reading.at)
  assert.equal(actual(window,d.sessions),40)
  assert.equal(actual(window,[]),30)
  assert.throws(()=>applyReadings(draft.quotas,[{...reading,at:now-100}],now+150,d),/过期/)
  assert.throws(()=>applyReadings(draft.quotas,[{...reading,used:99}],now+150,d),/超出/)
})
test('a valid weekly reading survives an expired short limit',()=>{
  const plan=preset('codex',now)
  const short={name:'5h',used:50,at:now-60000,minutes:300,next:now-1}
  const week={name:'week',used:12,at:now-60000,minutes:10080,next:now+HOUR}
  const r=applyReadings(plan.quotas,[short,week],now,{...emptyLedger(),subs:[plan]})
  assert.equal(r.skipped,1)
  assert.equal(r.quotas[0].used,0)
  assert.equal(r.quotas[1].used,12)
  assert.deepEqual(r.ids,[plan.quotas[1].id])
})

test('past session amounts keep their original units when a subscription changes',()=>{
  const next={...q,unit:'积分',cap:200,used:0}
  const plan={...s,quotas:[next]}
  const after={...session,amounts:amountsFor(plan,{},session)}
  assert.deepEqual(after.amounts,session.amounts)
  assert.equal(actual(next,[after]),0)
  assert.equal(amountsFor(plan,{[q.id]:5},session)[0].unit,'积分')
  assert.equal(amountsFor(plan,{[q.id]:5},session).length,1)
  assert.deepEqual(amountsFor(s,{[q.id]:0},session),[])
  assert.deepEqual(amountsFor({...plan,quotas:[makeQuota('week',now)]},{},session),session.amounts)
})

test('live percentages preserve decimal values and never round an almost-empty or almost-full reading to the endpoint',()=>{
  assert.equal(livePercent(68.5),'68.5%')
  assert.equal(livePercent(31.4756,true),'31.4756%')
  assert.equal(livePercent(0.02),'<0.1%')
  assert.equal(livePercent(99.99),'>99.9%')
  assert.equal(livePercent(99.99999,true),'>99.9999%')
  assert.equal(livePercent(0.00001,true),'<0.0001%')
  assert.equal(livePercent(0),'0%')
  assert.equal(livePercent(100),'100%')
})

test('project and session durations use hours and minutes without rounding cumulative work',()=>{
  assert.equal(timeSpent(0),'0 分钟')
  assert.equal(timeSpent(18),'18 分钟')
  assert.equal(timeSpent(60),'1 小时')
  assert.equal(timeSpent(1731),'28 小时 51 分钟')
})
