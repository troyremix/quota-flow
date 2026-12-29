import assert from 'node:assert/strict'
import test from 'node:test'
import { DateTime } from 'luxon'
import { activity, actual, analyze, HOUR, makeQuota, pace, getView, overview, reconcile, resetsSince, resetWindow, rollover } from '../src/core/quota'
import { dataSchema, emptyLedger, type Session, uid } from '../src/core/schema'
import { draftOf, saveSession, saveSubscription } from '../src/core/edit'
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
test('the tightest window limits availability, paused and exhausted plans are not suggested',()=>{
  const blocked={...s,quotas:[q,{...makeQuota('week',now),used:100}]}
  assert.equal(overview(blocked,[]).remaining,0)
  assert.equal(analyze({...data,subs:[blocked]},now).priority,undefined)
  assert.equal(analyze({...data,subs:[{...s,paused:true}]},now).average,null)
})
test('the demo validates and chart groups real local calendar days',()=>{
  const demo=dataSchema.parse(sampleData(now))
  const stats=analyze(demo,now)
  assert.equal(stats.average,60)
  assert.equal(stats.today,3)
  assert.equal(stats.priority.sub.name,'Claude Code')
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

test('a nearly empty longer window takes precedence over short-window urgency',()=>{
  const week={...makeQuota('week',now),used:98,next:now+90*HOUR}
  const limited={...s,quotas:[q,week]}
  const other=preset('gemini',now)
  other.quotas[0].next=now+HOUR*5
  const stats=analyze({...data,subs:[limited,other]},now)
  assert.equal(stats.priority.sub.id,other.id)
  assert.equal(stats.views[0].constrained?.q.id,week.id)
  assert.equal(stats.views[0].remaining,2)
  assert.equal(stats.views[0].nearest.q.id,q.id)
  assert.equal(stats.views[0].primary.q.id,week.id)
  assert.equal(analyze({...data,subs:[limited]},now).priority.sub.id,s.id)
})
test('pacing is per window, unit and actual time to reset',()=>{
  assert.equal(pace(getView({...q,used:40,next:now+2*HOUR},[]),now),'按剩余时间均分，每小时约 30 个百分点')
  assert.equal(pace(getView({...q,cap:300,unit:'条',used:150,next:now+72*HOUR},[]),now),'按剩余时间均分，每天约 50 条')
  assert.equal(pace(getView(q,[]),now),'重置前还可用 76%')
  assert.equal(pace(getView({...q,next:null},[]),now),'')
  assert.equal(pace(getView({...q,used:100},[]),now),'')
})

test('an editor left open over a reset cannot overwrite the new allowance',()=>{
  const stale=draftOf(data,s)
  const updated=reconcile(data,q.next)
  assert.throws(()=>saveSubscription(updated,stale,q.next+100),/编辑期间重置/)
  assert.equal(actual(updated.subs[0].quotas[0],updated.sessions),0)
})
