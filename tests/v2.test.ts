import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomBytes} from 'node:crypto'
import {notifySample,pushAPI,trustedEndpoint} from '../worker/push'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyLedger,dataSchema,type Project} from '../src/core/schema'
import {acceptReport,emptyFeed,feedSchema,isResetEstimate,type QuotaReport,type LiveFeed} from '../src/core/live'
import {accumulate,catalogChange,emptyCatalog,extraSchema,modelGroups,NEW_FOR,summarize,updateCatalog,type Extra,type ModelItem} from '../src/core/telemetry'
import {projectFeed,removeSession,withoutReadings} from '../src/core/projection'
import {projectOrder,setProjectNote} from '../src/core/github'
import {saveSession} from '../src/core/edit'
import {fees,fromDay,sessionSummary} from '../src/core/report'
import {liveAPI} from '../worker/live'
import worker from '../worker'
import {type Database} from '../worker/api'
import {parseLaunches,newsAPI} from '../worker/announcements'
import {commitTitle} from '../worker/github-client'
import {branchFeed} from '../worker/github-feed'
import {alertPreferences,defaultAlerts,muted,alertsFor} from '../src/core/alerts'

const now=Date.parse('2026-09-11T12:30:00Z'),minute=60000,day=86400000
const device='a'.repeat(32),origin='https://isolated.example'
export function setup(){
  const sql=new DatabaseSync(':memory:')
  for(const file of ['0001_quota_feeds','0004_models_and_alerts'])sql.exec(readFileSync('drizzle/'+file+'.sql','utf8'))
  const db={prepare(q:string){
    const stmt=sql.prepare(q)
    return {bind(...params:(string|number)[]){
      return {first:()=>stmt.get(...params)??null,run:()=>({meta:{changes:stmt.run(...params).changes}})}
    }}
  }} as unknown as Database
  return {sql,db}
}
const model=(id:string,name=id):ModelItem=>({id,name,primary:false,efforts:['low','high']})
const good=(...items:ModelItem[])=>({status:'ok' as const,items})
const a=model('gpt-release','GPT Release'),b=model('gpt-study','GPT Study')
const gem=(level:string)=>model('gemini-new-'+level.toLowerCase(),'Gemini New ('+level+')')
function extra(auto=false):Extra{
  return {version:2,auto,codex:{catalog:good(a),activity:auto?{status:'ok',entries:[{key:'f'.repeat(32),at:now-1}]}:null},
    gemini:{catalog:good(gem('Low'),gem('High')),activity:null}}
}
function report(at:number,left=72,next:number|null=at+90*minute):QuotaReport{
  return {codex:{status:'ok',windows:[{group:'codex',id:'primary',left,amount:null,next,minutes:300}],allowed:true,resetCredits:null},
    gemini:{status:'ok',allowed:null,resetCredits:null,windows:[{group:'gemini',id:'m300',minutes:300,left:100,amount:null,next:at+300*minute}]}}
}
function read(old:LiveFeed,at:number,usage=report(at),fields:Extra|undefined=extra()){
  const feed=acceptReport(old,usage,at)
  feed.insights=accumulate(old,feed,fields,at,isResetEstimate)
  return feedSchema.parse(feed)
}
const initial=()=>emptyFeed(device,now-10000)
function request(body?:unknown,version=true,owner='alice'){
  const headers=new Headers({'X-QuotaFlow':'1',Origin:origin,'Content-Type':'application/json','oai-authenticated-user-id':owner})
  if(version)headers.set('X-QuotaFlow-Version','2')
  return new Request(origin+'/api/live',{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers})
}

test('only successful new scans trigger enrichment, distinguishing a family from an effort or status change',()=>{
  const first=read(initial(),now)
  assert.equal(catalogChange(null,first),'added')
  const next=extra()
  next.gemini.catalog=good(gem('High'),gem('Max'))
  next.codex.catalog=null
  const variant=read(first,now+minute,report(now+minute),next)
  assert.equal(catalogChange(first,variant),'scan')
  next.gemini.catalog={status:'login',items:[]}
  const missing=read(variant,now+2*minute,report(now+2*minute),next)
  assert.equal(catalogChange(variant,missing),'none')
  next.codex.catalog=good(a,b)
  assert.equal(catalogChange(missing,read(missing,now+3*minute,report(now+3*minute),next)),'added')
})
test('the assistant alone starts public discovery in the background without exposing personal identifiers',async t=>{
  const {db,sql}=setup()
  sql.exec(readFileSync('drizzle/0005_benchmarks.sql','utf8'))
  const pending:Promise<unknown>[]=[],outbound:string[]=[]
  const ctx={waitUntil(task:Promise<unknown>){pending.push(task)}}
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    outbound.push(JSON.stringify([url,options]))
    return new Response('',{status:503})
  })
  await liveAPI(request({action:'pair',device,previous:null}),db,Date.now()-60000)
  const fields=extra()
  fields.codex.catalog=good(model('gpt-private-alias','Sensitive Label'))
  const sample={action:'push',device,report:report(Date.now()),extra:fields}
  const response=await worker.fetch(request(sample),{DB:db},ctx)
  assert.equal(response.status,200)
  assert.equal(pending.length,2)
  await Promise.all(pending)
  assert.equal(outbound.length,11)
  assert.match(outbound.join(' '),/arena\.ai/)
  assert.match(outbound.join(' '),/aistudio\.google\.com/)
  assert.doesNotMatch(outbound.join(' '),/gpt-private-alias|Sensitive Label|alice|oai-authenticated|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/)
  assert.equal((await worker.fetch(request(sample),{DB:db},ctx)).status,429)
  assert.equal(pending.length,2)
  sql.close()
})
test('baseline models are silent, renamed labels preserve identity and new efforts do not create new families',()=>{
  const original=updateCatalog(emptyCatalog(),good(gem('Low'),gem('High')),now,'gemini')
  assert.deepEqual(modelGroups('gemini',original,now).map(g=>[g.title,g.added,g.variants.length]),[['Gemini New',false,2]])
  const next=updateCatalog(original,good(gem('XHigh'),gem('High'),gem('Low'),model('orchestrator','Orchestrator (New)')),now+minute,'gemini')
  assert.deepEqual(modelGroups('gemini',next,now+minute).map(g=>[g.key,g.added]),[['orchestrator',true],['gemini-new',false]])
  assert.ok(!modelGroups('gemini',next,now+NEW_FOR+minute).some(g=>g.added))
  const renamed=updateCatalog(next,good(model('orchestrator','Orchestrator Plus')),now+2*minute,'gemini')
  assert.equal(renamed.items[0].first,now+minute)
  assert.equal(renamed.absent.filter(m=>m.confirmed).length,0)
})
test('newly discovered families keep one badge and the original date when effort levels change',()=>{
  const seed=updateCatalog(emptyCatalog(),good(a),now,'gemini')
  const first=updateCatalog(seed,good(a,gem('Low')),now+minute,'gemini')
  const expanded=updateCatalog(first,good(a,gem('Low'),gem('High')),now+minute*2,'gemini')
  const changed=updateCatalog(expanded,good(a,gem('Max')),now+minute*3,'gemini')
  for(const catalog of [expanded,changed]){
    const [group]=modelGroups('gemini',catalog,now+minute*3)
    assert.equal(group.first,now+minute)
    assert.equal(group.added,true)
    assert.equal(modelGroups('gemini',catalog,now+minute+NEW_FOR).some(g=>g.added),false)
  }
})
test('transient errors preserve timestamps and confirmations require two valid model reads',()=>{
  const original=updateCatalog(emptyCatalog(),good(a,b),now,'codex')
  const latest=updateCatalog(original,good(b),now+minute,'codex')
  const failed=updateCatalog(latest,{status:'login',items:[]},now+2*minute,'codex')
  assert.equal(failed.at,latest.at)
  assert.deepEqual(failed.items,latest.items)
  assert.equal(failed.absent[0].confirmed,false)
  const missing=updateCatalog(failed,good(b),now+3*minute,'codex')
  assert.equal(missing.absent[0].confirmed,true)
  const restored=updateCatalog(missing,good(a,b),now+4*minute,'codex')
  assert.equal(restored.absent.length,0)
  assert.equal(restored.items[0].first,now)
  assert.equal(restored.items[0].added,false)
})
test('models and sessions use a narrow allowlist, with explicit opt-in and no auth, titles or raw logs',()=>{
  assert.equal(extraSchema.safeParse(extra(true)).success,true)
  for(const value of [
    {...extra(true),auto:false},{...extra(),token:'never'},
    {...extra(),codex:{...extra().codex,catalog:good(a,a)}},
    {...extra(),codex:{...extra().codex,catalog:good()}},
    {...extra(),codex:{...extra().codex,catalog:good(model('sk-example'))}},
    {...extra(),codex:{...extra().codex,catalog:good(model('plain','<script>'))}},
    {...extra(true),codex:{catalog:null,activity:{status:'ok',entries:[{at:now,key:'f'.repeat(32),title:'secret'}]}}},
  ])assert.equal(extraSchema.safeParse(value).success,false)
})
test('no model event is generated on first use, missed checks, low-level effort changes or login failure',()=>{
  const before=initial(),first=read(before,now)
  assert.equal(alertsFor(before,first).length,0)
  const x=extra()
  x.gemini.catalog=good(gem('Max'),gem('Low'))
  x.codex.catalog=good(a,b)
  const next=read(first,now+minute,report(now+minute),x)
  const alerts=alertsFor(first,next)
  assert.equal(alerts.length,1)
  assert.match(alerts[0].line,/GPT Study/)
  const still=read(next,now+2*minute,report(now+minute),x)
  assert.equal(alertsFor(next,still).length,0)
  const failure=report(now+minute)
  failure.codex={status:'account',windows:[],allowed:null,resetCredits:null}
  const failed=read(still,now+3*minute,failure,x)
  assert.equal(failed.insights!.codex.state,'login')
  assert.equal(alertsFor(still,failed).length,0)
})
test('a reset only contributes its final measured sample, and never combines different subscriptions',()=>{
  const first=read(initial(),now,report(now,39,now+minute))
  const next=read(first,now+2*minute,report(now+2*minute,87,now+300*minute))
  const history=next.insights!.series.find(s=>s.provider==='codex')!
  assert.deepEqual(history.cycles,[[now+minute,39,false]])
  assert.equal(history.points.length,1)
  assert.equal(summarize(history,now+2*minute,7).used,61)
  assert.equal(alertsFor(first,next).filter(a=>a.kind==='reset').length,1)
  const distant=read(next,now+301*minute,report(now+301*minute,96))
  const summary=summarize(distant.insights!.series.find(s=>s.provider==='codex')!,now+301*minute,7)
  assert.deepEqual([summary.missing,summary.remaining,summary.exhausted],[1,39,0])
  assert.equal(distant.insights!.series.find(s=>s.provider==='gemini')!.cycles.length,0)
})
test('observed zero, stale samples, time ranges and missed resets stay distinct',()=>{
  const before=read(initial(),now,report(now,0,now+5*minute))
  const after=read(before,now+7*minute,report(now+7*minute,100))
  const series=after.insights!.series.find(s=>s.provider==='codex')!
  assert.deepEqual(summarize(series,now+7*minute,7),{valid:[],used:null,remaining:null,missing:1,exhausted:1})
  assert.equal(summarize(series,now+10*day,7).exhausted,0)
  assert.equal(summarize(series,now+10*day,30).exhausted,1)
  const expired=read(after,now+33*day,report(now+33*day))
  assert.ok(expired.insights!.series.every(s=>s.points.every(pt=>pt[0]>=now+31*day)))
})
test('version negotiation protects 1.x assistants, unchanged sampling, owner isolation and failed write notification gating',async()=>{
  const {db}=setup()
  const events:string[]=[]
  const run=(r:Request,t=now)=>liveAPI(r,db,t,(owner,_before,next)=>{events.push(owner+':'+next.receivedAt)})
  await run(request({action:'pair',device,previous:null}),now-10000)
  const sample={action:'push',device,report:report(now),extra:extra(true)}
  assert.equal((await run(request(sample))).status,200)
  assert.equal((await run(request(sample))).status,429)
  const feed=(await (await run(request())).json()).feed
  assert.equal(feed.insights.codex.items[0].name,a.name)
  assert.equal(feed.insights.sessions.length,1)
  assert.equal((await (await run(request(undefined,false))).json()).feed.insights,undefined)
  assert.equal((await (await run(request(undefined,true,'bob'))).json()).feed,null)
  const conditional=request()
  conditional.headers.set('X-QuotaFlow-Sample',[feed.pairedAt,feed.receivedAt,feed.requestedAt].join('-'))
  assert.deepEqual(await (await run(conditional)).json(),{unchanged:true,serverTime:now})
  assert.equal((await run(request({...sample,extra:{...extra(),unexpected:1}}),now+minute)).status,400)
  assert.deepEqual(events,['alice:'+now])
  assert.equal((await run(request({...sample,extra:undefined},false),now+minute)).status,200)
  const old=(await (await run(request())).json()).feed
  assert.equal(old.insights.assistant,1)
  assert.equal(old.insights.codex.items.length,1)
  await run(request({action:'disconnect',device}))
  assert.equal((await (await run(request())).json()).feed,null)
})
test('anonymous session projection deduplicates, discards impossible dates and survives edits without quota charges',()=>{
  const x=extra(true)
  const id=x.codex.activity!.entries[0].key
  x.codex.activity!.entries.push({key:id,at:now-500},{key:'a'.repeat(32),at:now+2*minute},{key:'b'.repeat(32),at:now-100*day})
  const first=read(initial(),now,report(now),x)
  const {data,links}=projectFeed(emptyLedger(),first,now)
  assert.equal(data.sessions.length,1)
  const row=data.sessions[0]
  assert.equal(row.at,now-1)
  assert.deepEqual(row.amounts,[])
  assert.deepEqual(withoutReadings(data,links),emptyLedger())
  const edited=withoutReadings(saveSession(data,{...row,title:'Personal label',minutes:12}),links)
  assert.equal(dataSchema.safeParse(edited).success,true)
  x.codex.activity!.entries=[{key:id,at:now+minute}]
  const later=read(first,now+minute,report(now+minute),x)
  const projected=projectFeed(edited,later,now+minute)
  assert.equal(projected.data.sessions[0].at,now+minute)
  assert.equal(projected.data.sessions[0].title,'Personal label')
  assert.equal(projected.data.sessions.length,1)
  const removed=withoutReadings(removeSession(projected.data,row),projected.links)
  assert.deepEqual(projectFeed(removed,later,now+minute).data.sessions,[])
})
test('pinned projects retain manual notes and newest actual work wins inside each group',()=>{
  const project:Project={id:'local',name:'Local',updatedAt:now,icon:'box',color:'green',progress:0,description:''}
  const projects=[project,{...project,id:'gh_r_23',updatedAt:now-minute}]
  const book=setProjectNote({...emptyLedger(),projects},projects[1].id,true,'  Review release  ')
  assert.equal(dataSchema.parse(book).projectNotes?.gh_r_23.next,'Review release')
  assert.equal(projectOrder(book,projects)[0].id,'gh_r_23')
  const unpin=setProjectNote(book,projects[1].id,false,'')
  assert.equal(projectOrder(unpin,projects)[0].id,'local')
  assert.deepEqual(unpin.projectNotes,{})
})
test('cost report annualizes by currency and only counts days with actual session metadata',()=>{
  const current=read(initial(),now,report(now),extra(true))
  const {data}=projectFeed(emptyLedger(),current,now)
  const s={...data.subs[0],price:240,billing:'year' as const}
  assert.match(fees([s,{...s,price:999,paused:true}]),/20\.00 USD/)
  assert.match(fees([s,{...s,currency:'CNY'}]),/20\.00 USD \+ .*20\.00 CNY/)
  const summary=sessionSummary({...data,sessions:[...data.sessions,{...data.sessions[0],id:'other',at:now-5000}]},s,now,7)
  assert.deepEqual(summary,{count:2,days:1,minutes:0,monthDays:1,costPerDay:20,monthly:20})
  assert.ok(fromDay(now,7)<now-6*day)
})
test('GitHub commit titles are bounded first lines only, for API and verified public feeds',()=>{
  assert.equal(commitTitle(' A title\nprivate body'),'A title')
  assert.equal(commitTitle('t'.repeat(170)).length,160)
  const sha='e'.repeat(40)
  const xml='<feed xmlns="http://www.w3.org/2005/Atom"><id>tag:github.com,2008:/owner/work/commits/'+sha+'</id><entry><id>tag:github.com,2008:Grit::Commit/'+sha+'</id><updated>2026-09-11T12:00:00Z</updated><title>Fix A &amp; B</title><content>private body</content></entry></feed>'
  const p={name:'work',private:false,board:null} as Parameters<typeof branchFeed>[2]
  assert.equal(branchFeed(xml,'owner',p)?.subject,'Fix A & B')
  assert.equal(branchFeed(xml,'owner',{...p,private:true}),null)
})

const item=(title:string,link='https://developers.openai.com/codex/changelog/#release')=>'<item><title>'+title+'</title><link>'+link+'</link><pubDate>Fri, 11 Sep 2026 00:00:00 GMT</pubDate></item>'
const rss=[item('GPT-7 Example in Codex'),item('GPT-7 retires in Codex'),item('Codex CLI release'),item('GPT-7 in Codex','https://outside.example/')].join('')
const logs='Model launch·September 10, 2026\n\n### Gemini Example\n\n---\n'
test('official announcements do not mistake client releases, retirements or external links for a new model',()=>{
  assert.deepEqual(parseLaunches('codex',rss).map(i=>i.title),['GPT-7 Example in Codex'])
  assert.deepEqual(parseLaunches('gemini',logs.repeat(2)).map(i=>i.title),['Gemini Example'])
  assert.deepEqual(parseLaunches('gemini',logs.replace('Example','<a>')),[])
})
test('Codex news uses the current official feed and quarantines cached failures from its old endpoint',async t=>{
  const {sql,db}=setup()
  sql.prepare('INSERT INTO model_announcements(provider,retry_at) VALUES(?,?)').run('codex',now+900000)
  const link='https://learn.chatgpt.com/docs/changelog#stable'
  const input=item('GPT-7 in Codex',link)+item('GPT-8 in Codex',link.replace('.com/','.com.example/'))+rss
  const requests:string[]=[]
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    requests.push(url)
    assert.equal(options.redirect,'error')
    return new Response(url.endsWith('.md')?logs:input)
  })
  const r=new Request(origin+'/api/model-news',{headers:{'X-QuotaFlow':'1'}})
  const news=await (await newsAPI(r,db,now)).json()
  assert.ok(requests.includes('https://learn.chatgpt.com/docs/changelog/rss.xml'))
  assert.deepEqual(news.codex.items.map((m:{anchor:string})=>m.anchor),['#stable','#release'])
})
test('official announcement checks are cached and retain the last success on network failure',async t=>{
  const {db}=setup()
  let calls=0
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    calls++
    assert.equal(options.redirect,'error')
    assert.equal(new Headers(options.headers).has('Authorization'),false)
    return calls>2?new Response('',{status:503}):new Response(url.endsWith('.md')?logs:rss)
  })
  const r=new Request(origin+'/api/model-news',{headers:{'X-QuotaFlow':'1'}})
  const first=await (await newsAPI(r,db,now)).json()
  assert.equal(first.gemini.items.length,1)
  assert.equal(first.codex.items.length,1)
  assert.deepEqual(await (await newsAPI(r,db,now+minute)).json(),first)
  assert.equal(calls,2)
  assert.deepEqual(await (await newsAPI(r,db,now+day)).json(),first)
  assert.equal(calls,4)
})

function keys(){
  const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const {x,y,d}=pair.privateKey.export({format:'jwk'})
  const publicKey=Buffer.concat([Buffer.of(4),Buffer.from(x!,'base64url'),Buffer.from(y!,'base64url')]).toString('base64url')
  return {publicKey,privateKey:d}
}
const endpoint='https://web.push.apple.com/QF-device-token'
const register=()=>({
  action:'register',
  subscription:{endpoint,keys:{p256dh:keys().publicKey,auth:randomBytes(16).toString('base64url')}},
  preferences:{...defaultAlerts(),quiet:false,zone:'UTC',low:true,soon:true},
})
function pushRequest(body?:unknown,owner='alice',source=origin,id=device){
  return new Request(origin+'/api/push',{method:body?'POST':'GET',
    headers:{Origin:source,'X-QuotaFlow':'1','X-QuotaFlow-Browser':id,'Content-Type':'application/json','oai-authenticated-user-id':owner},
    body:body?JSON.stringify(body):undefined})
}
test('push subscriptions reject unsafe or spoofed endpoints before any network request',async t=>{
  const {db}=setup(),env={QF_PUSH_KEYS:JSON.stringify(keys())}
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected request')})
  const data=register()
  assert.ok(trustedEndpoint(endpoint))
  assert.ok(trustedEndpoint('https://fcm.googleapis.com/fcm/send/SJdvuDX1:APA91b-f'))
  assert.ok(trustedEndpoint('https://updates.push.services.mozilla.com/wpush/v2/AAA_BBB'))
  assert.ok(trustedEndpoint('https://wns2-blu.notify.windows.com/?token=A%2B'))
  for(const url of ['http://web.push.apple.com/foo','https://127.0.0.1/','https://web.push.apple.com@outside.test/path',
      'https://web.push.apple.com:1234/path','https://other.test/?web.push.apple.com','https://web.push.apple.com/../api',
      'https://fcm.googleapis.com/api/token','https://web.push.apple.com.external.test/x','https://web.push.apple.com/a#b']){
    assert.equal((await pushAPI(pushRequest({...data,subscription:{...data.subscription,endpoint:url}}),db,env,now)).status,400)
  }
  assert.equal((await pushAPI(pushRequest(data,''),db,env,now)).status,401)
  assert.equal((await pushAPI(pushRequest(data,'alice','https://other.test'),db,env,now)).status,403)
  assert.equal((await pushAPI(pushRequest(data,'alice',origin,'not-id'),db,env,now)).status,400)
  assert.equal((await pushAPI(pushRequest(data),db,{},now)).status,503)
  assert.equal(network.mock.callCount(),0)
})
test('VAPID Web Push is encrypted, deduplicated and scoped to an opted-in installation; expired devices are removed',async t=>{
  const {db}=setup(),vapid=keys(),env={QF_PUSH_KEYS:JSON.stringify(vapid)}
  const data=register()
  let status=201
  const deliveries:{url:string;options:RequestInit}[]=[]
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    deliveries.push({url,options})
    return new Response(null,{status})
  })
  const run=(body?:unknown,who?:string,at=now)=>pushAPI(pushRequest(body,who),db,env,at)
  const pre=await (await run()).json()
  assert.deepEqual(pre,{publicKey:vapid.publicKey,preferences:null})
  assert.equal((await run(data)).status,200)
  assert.equal(deliveries.length,0)
  assert.equal((await (await run(undefined,'bob')).json()).preferences,null)
  assert.equal((await run({action:'test'},'bob')).status,404)
  assert.equal((await run({action:'test'})).status,200)
  assert.equal((await run({action:'test'})).status,429)
  assert.equal(deliveries.length,1)
  assert.equal(deliveries[0].url,endpoint)
  const {headers,body,redirect}=deliveries[0].options
  assert.equal(redirect,'error')
  assert.equal(new Headers(headers).get('content-encoding'),'aes128gcm')
  assert.match(new Headers(headers).get('authorization')??'',/^vapid t=.+, k=/)
  assert.equal(Buffer.from(body as Uint8Array).includes('QuotaFlow'),false)
  const first=read(initial(),now)
  const low=read(first,now+minute,report(now+minute,10))
  const fire=(owner='alice')=>notifySample(db,env,origin,owner,first,low)
  await fire('bob')
  assert.equal(deliveries.length,1)
  await Promise.all([fire(),fire(),fire()])
  assert.equal(deliveries.length,2)
  await fire()
  assert.equal(deliveries.length,2)
  const quiet={...data,preferences:{...data.preferences,quiet:true,from:11,to:14}}
  assert.equal((await run(quiet)).status,200)
  const depleted=read(low,now+minute*2,report(now+minute*2,0))
  await notifySample(db,env,origin,'alice',low,depleted)
  assert.equal(deliveries.length,2)
  assert.equal((await run(data)).status,200)
  await notifySample(db,env,origin,'alice',low,depleted)
  assert.equal(deliveries.length,2)
  status=410
  assert.equal((await run({action:'test'},undefined,now+2*minute)).status,410)
  assert.equal((await (await run()).json()).preferences,null)
  assert.equal((await run(data)).status,200)
  assert.equal((await run({action:'remove'})).status,200)
  assert.equal((await (await run()).json()).preferences,null)
})
test('threshold alerts are about observed events, including known deadlines only',()=>{
  const before=read(initial(),now)
  const near=read(before,now+minute,report(now+minute,15,now+30*minute))
  assert.deepEqual(alertsFor(before,near).map(a=>a.kind),['low','soon'])
  const empty=read(near,now+2*minute,report(now+2*minute,0,now+30*minute))
  assert.deepEqual(alertsFor(near,empty).map(a=>a.kind),['empty'])
  const repeat=read(empty,now+3*minute,report(now+3*minute,0,now+30*minute))
  assert.deepEqual(alertsFor(empty,repeat),[])
  const late=read(repeat,now+3*day,report(now+3*day,59))
  assert.deepEqual(alertsFor(repeat,late),[])
  assert.equal(alertPreferences.safeParse({...defaultAlerts(),zone:'fake/home'}).success,false)
  assert.equal(alertPreferences.safeParse({...defaultAlerts(),from:1,to:1}).success,false)
  const prefs={...defaultAlerts(),zone:'Asia/Shanghai',from:23,to:8}
  assert.equal(muted(prefs,Date.parse('2026-10-09T15:00:00Z')),true)
  assert.equal(muted(prefs,Date.parse('2026-10-09T23:00:00Z')),true)
  assert.equal(muted(prefs,Date.parse('2026-10-10T00:00:00Z')),false)
})
