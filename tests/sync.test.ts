import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {ledgerAPI,type Database} from '../worker/api'
import {liveAPI} from '../worker/live'
import {acceptReport,emptyFeed,groupViews,isResetEstimate,reportSchema,resetHistory,type LiveFeed,type QuotaReport} from '../src/core/live'
import {dataSchema,emptyLedger} from '../src/core/schema'
import {dashboardStats,projectFeed,withoutReadings,savePlan} from '../src/core/projection'
import {preset} from '../src/core/catalog'

function setup(){
  const sql=new DatabaseSync(':memory:')
  sql.exec(readFileSync('drizzle/0000_ledgers.sql','utf8'))
  sql.exec(readFileSync('drizzle/0001_quota_feeds.sql','utf8'))
  const db={prepare(query:string){
    const stmt=sql.prepare(query)
    return {bind(...args:(number|string)[]){
      return {first:()=>stmt.get(...args)||null,run:()=>({meta:{changes:stmt.run(...args).changes}})}
    }}
  }} as unknown as Database
  return db
}
const origin='https://private-app.example.com'
const first={rev:0,ledger:{...emptyLedger(),subs:[preset('claude',Date.now())]}}
function request(owner:string,body?:unknown,src=origin){
  const headers:Record<string,string>={'X-QuotaFlow':'1','Content-Type':'application/json','Origin':src}
  if(owner) headers['oai-authenticated-user-id']=owner
  return new Request(origin+'/api/ledger',{method:body?'PUT':'GET',body:body?JSON.stringify(body):undefined,headers})
}

test('authenticated personal stores are isolated, revision-checked and never cached',async()=>{
  const db=setup()
  assert.equal((await ledgerAPI(request(''),db)).status,401)
  const initial=await ledgerAPI(request('alice'),db)
  assert.equal(initial.headers.get('Cache-Control'),'private, no-store')
  assert.deepEqual(await initial.json(),{rev:0,ledger:null})
  assert.equal((await ledgerAPI(request('alice',first),db)).status,200)
  assert.equal((await ledgerAPI(request('alice',first),db)).status,409)
  assert.deepEqual(await (await ledgerAPI(request('alice'),db)).json(),{...first,rev:1})
  assert.deepEqual(await (await ledgerAPI(request('bob'),db)).json(),{rev:0,ledger:null})
  assert.equal((await ledgerAPI(request('bob',{...first,rev:1}),db)).status,409)
  const second={rev:1,ledger:emptyLedger()}
  assert.equal((await ledgerAPI(request('alice',second),db)).status,200)
  assert.equal((await ledgerAPI(request('alice',second),db)).status,409)
  assert.deepEqual(await (await ledgerAPI(request('alice'),db)).json(),{...second,rev:2})
})
test('cross-site writes, malformed ledgers and large requests fail closed',async()=>{
  const db=setup()
  assert.equal((await ledgerAPI(request('alice',first,'https://unrelated.example'),db)).status,403)
  assert.equal((await ledgerAPI(request('alice',{rev:0,ledger:{}}),db)).status,400)
  assert.equal((await ledgerAPI(request('alice',{rev:0,ledger:{pad:'x'.repeat(8*1024*1024)}}),db)).status,413)
})
test('only a complete, bounded static release can be served by the private gateway',async()=>{
  const {validRelease}=await import('../worker/release')
  const assets={
    '/index.html':['text/html;charset=utf-8','YWJj'],
    '/sw.js':['text/javascript;charset=utf-8','YWJj'],
    '/manifest.webmanifest':['application/manifest+json','YWJj'],
  }
  const release={format:1,accountSync:1,revision:'f'.repeat(40),assets}
  assert.equal(validRelease(release),true)
  assert.equal(validRelease({...release,accountSync:undefined}),false)
  assert.equal(validRelease({...release,assets:{}}),false)
  assert.equal(validRelease({...release,format:2}),false)
  assert.equal(validRelease({...release,assets:{...assets,'/api/ledger':['text/html','YWJj']}}),false)
  assert.equal(validRelease({...release,assets:{...assets,'/assets/a.js':['text/html\nTest','YWJj']}}),false)
})

test('private frontend follows releases without forwarding credentials and survives failed requests',async t=>{
  const {frontend}=await import('../worker/release')
  const embedded={format:1 as const,accountSync:1 as const,revision:'a'.repeat(40),assets:{
    '/index.html':['text/html;charset=utf-8','YWJj'] as [string,string],
    '/sw.js':['text/javascript;charset=utf-8','YWJj'] as [string,string],
    '/manifest.webmanifest':['application/manifest+json','YWJj'] as [string,string],
  }}
  const next={...embedded,revision:'b'.repeat(40)}
  const requests:{url:string;opts?:RequestInit}[]=[]
  t.mock.method(globalThis,'fetch',async (url:string,opts?:RequestInit)=>{
    requests.push({url,opts})
    if(requests.length===3) return new Response(gzipSync(JSON.stringify(next)))
    return new Response('',{status:503})
  })
  const first=await frontend(embedded)
  assert.equal(first.source,'embedded')
  const current=await frontend(embedded,Date.now()+180000)
  assert.equal(current.source,'github')
  assert.equal(current.release.revision,next.revision)
  assert.equal((await frontend(embedded,Date.now()+360000)).release.revision,next.revision)
  assert.equal(requests.length,5)
  for(const {url,opts} of requests){
    assert.match(url,/^https:\/\/(troyremix\.github\.io|raw\.githubusercontent\.com)\//)
    assert.match(new URL(url).search,/^\?window=\d+$/)
    assert.equal(opts?.credentials,'omit')
    assert.equal(opts?.redirect,'error')
    assert.equal(opts?.headers,undefined)
  }
})

test('large personal histories round-trip and unchanged devices can check only the revision',async()=>{
  const db=setup()
  const projects=Array.from({length:350},(_,i)=>({id:'p'+i,name:'项目 '+i,description:'数'.repeat(2000),
    color:'blue',icon:'box',progress:0,updatedAt:Date.now()}))
  const entry={rev:0,ledger:{...emptyLedger(),projects}}
  assert.equal((await ledgerAPI(request('alice',entry),db)).status,200)
  assert.deepEqual(await (await ledgerAPI(request('alice'),db)).json(),{...entry,rev:1})
  const check=request('alice')
  check.headers.set('X-QuotaFlow-Revision','1')
  assert.deepEqual(await (await ledgerAPI(check,db)).json(),{rev:1,unchanged:true})
  const newer=request('alice')
  newer.headers.set('X-QuotaFlow-Revision','2')
  assert.deepEqual(await (await ledgerAPI(newer,db)).json(),{...entry,rev:1})
})

function syncRequest(owner:string,body?:unknown,src=origin){
  const req=request(owner,body,src)
  return new Request(origin+'/api/live',{headers:req.headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})
}
const start=Date.parse('2026-08-01T01:00Z'),device='b'.repeat(32)
const sample:QuotaReport={
  codex:{status:'ok',allowed:true,resetCredits:1,windows:[
    {group:'codex',id:'primary',left:50,next:start+60000,minutes:300,amount:null},
    {group:'codex',id:'secondary',left:8,next:start+86400000,minutes:10080,amount:null}
  ]},
  gemini:{status:'ok',allowed:null,resetCredits:null,windows:[
    {group:'gemini',id:'m300',left:0,next:start+60000,minutes:300,amount:null},
    {group:'third-party',id:'m10080',left:96,next:null,minutes:10080,amount:null}
  ]}
}
const pairing={action:'pair',device,previous:null}
const upload={action:'push',device,report:sample}

test('an authenticated paired helper updates only its own feed, separate from project edits',async()=>{
  const db=setup()
  const call=(actor:string,body?:unknown,time=start,site=origin)=>liveAPI(syncRequest(actor,body,site),db,time)
  assert.equal((await call('',pairing)).status,401)
  assert.equal((await call('alice',pairing,start,'https://external.example')).status,403)
  assert.equal((await call('alice',upload)).status,409)
  await ledgerAPI(request('alice',first),db)
  assert.equal((await call('alice',pairing)).status,200)
  assert.equal((await call('alice',upload)).status,200)
  assert.equal((await call('bob',upload)).status,409)
  assert.equal((await (await call('bob')).json()).feed,null)
  const get=await call('alice')
  assert.equal(get.headers.get('Cache-Control'),'private, no-store')
  const {feed}=await get.json() as {feed:LiveFeed}
  assert.equal(feed.codex!.windows[1].left,8)
  assert.equal(feed.gemini!.windows[1].left,96)
  assert.equal((await call('alice',upload)).status,429)
  const poke=await call('alice',{device,action:'refresh'},start+20000)
  assert.equal((await poke.json()).feed.requestedAt,start+20000)
  assert.equal((await call('alice',{device,action:'disconnect'})).status,200)
  assert.equal((await call('alice',upload,start+240000)).status,409)
  assert.equal((await (await call('alice')).json()).feed,null)
  assert.deepEqual(await (await ledgerAPI(request('alice'),db)).json(),{...first,rev:1})
})
test('only metric fields are accepted and changing computers requires explicit matching consent',async()=>{
  assert.equal(reportSchema.safeParse(sample).success,true)
  const db=setup()
  await liveAPI(syncRequest('alice',pairing),db,start)
  for(const extra of [{token:'test'},{email:'private'},{status:'ok',windows:[]},{windows:[{...sample.codex.windows[0],left:101}]},{windows:[sample.gemini.windows[0]]}]){
    const report={...sample,codex:{...sample.codex,...extra}}
    assert.equal((await liveAPI(syncRequest('alice',{...upload,report}),db,start)).status,400)
  }
  const other={...pairing,device:'1'.repeat(32)}
  assert.equal((await liveAPI(syncRequest('alice',other),db,start)).status,409)
  assert.equal((await liveAPI(syncRequest('alice',{...other,previous:device}),db,start)).status,200)
  assert.equal((await liveAPI(syncRequest('alice',upload),db,start)).status,409)
})
test('a failed provider preserves its last good values and does not block its peer',()=>{
  const first=acceptReport(emptyFeed(device,start),sample,start)
  const next=acceptReport(first,{codex:{status:'timeout',allowed:null,resetCredits:null,windows:[]},gemini:sample.gemini},start+55000)
  assert.equal(next.codex!.at,start)
  assert.equal(next.gemini!.at,start+55000)
  assert.equal(next.codex!.windows[0].left,50)
  assert.equal(groupViews(next.codex!,start+55000)[0].valid,false)
  assert.equal(groupViews(next.gemini!,start+55000)[0].id,'third-party')
  assert.equal(groupViews(first.codex!,start)[0].remaining,8)
  assert.equal(groupViews(first.codex!,start+60000)[0].valid,false)
  assert.equal(groupViews(first.gemini!,start+3*60000+1).some(g=>g.valid),false)
})
test('only a later provider reading can confirm a reset, never a timer or duplicate upload',()=>{
  const initial=acceptReport(emptyFeed(device,start),sample,start)
  const after=structuredClone(sample)
  after.codex.windows[0].next=start+5*3600000
  after.codex.windows[0].left=93
  assert.equal(acceptReport(initial,after,start+10000).events.length,0)
  const next=acceptReport(initial,after,start+70000)
  assert.equal(next.events.length,1)
  assert.equal(next.events[0].at,start+60000)
  assert.equal(next.codex!.windows[0].resets,1)
  assert.equal(acceptReport(next,after,start+81000).events.length,1)
  assert.equal(next.codex!.windows[1].resets,0)
})

test('every subscription has its own primary windows and independent availability',()=>{
  const feed=acceptReport(emptyFeed(device,start),sample,start)
  const {data,links}=projectFeed(emptyLedger(),feed,start)
  const stats=dashboardStats(data,start,links,feed)
  assert.equal(stats.plans.length,2)
  assert.equal(stats.manual.length,0)
  assert.equal(stats.planned.length,4)
  assert.equal(stats.linked[0].main?.remaining,8)
  assert.equal(stats.availableCount,1)
  assert.equal(stats.available[0].sub.provider,'codex')
  assert.equal(stats.available[0].primary.q.title,'每周')
  assert.equal(stats.warning.length,3)
  assert.equal(stats.totalResets,0)
  assert.deepEqual(withoutReadings(data,links),emptyLedger())
})

test('failure, expiry, restricted usage and offline cache do not inflate available counts',()=>{
  const feed=acceptReport(emptyFeed(device,start),sample,start)
  for(const [at,online] of [[start+60000,true],[start,false],[start+181000,true]] as const){
    const {data,links}=projectFeed(emptyLedger(),feed,at,online)
    const view=dashboardStats(data,at,links,feed)
    assert.equal(view.active.length,0)
    assert.equal(view.available.length,0)
    assert.equal(view.availableCount,0)
    assert.equal(view.plans.length,2)
    assert.equal(view.unknownCount,2)
  }
  const blocked=structuredClone(feed)
  blocked.codex!.allowed=false
  const {data,links}=projectFeed(emptyLedger(),blocked,start)
  const view=dashboardStats(data,start,links,blocked)
  assert.equal(view.available.length,0)
  assert.equal(view.active[0].remaining,0)
  assert.equal(view.availableCount,0)
})

test('count-only windows remain readable and usable without fabricating a rate',()=>{
  const feed=acceptReport(emptyFeed(device,start),{codex:{status:'login',allowed:null,resetCredits:null,windows:[]},
    gemini:{...sample.gemini,windows:[{...sample.gemini.windows[0],left:null,amount:14}]}},start)
  const {data,links}=projectFeed(emptyLedger(),feed,start)
  const stats=dashboardStats(data,start,links,feed)
  assert.equal(stats.availableCount,1)
  assert.equal(stats.linked[1].main?.remaining,null)
  assert.equal(stats.planned[0].amount,14)
  assert.equal(stats.planned[0].remaining,null)
  assert.equal(stats.planned[0].next,start+60000)
  assert.equal(stats.available.length,0)
})

test('tracking a project never overwrites calibrated balances, duplicate providers or a restored backup',()=>{
  const tracked={...preset('codex',start),name:'Personal',price:20}
  const base={...emptyLedger(),subs:[tracked,preset('gemini',start),preset('gemini',start)]}
  const feed=acceptReport(emptyFeed(device,start),sample,start)
  const {data,links}=projectFeed(base,feed,start)
  assert.equal(links.get(tracked.id)?.source,tracked)
  assert.equal(data.subs.length,4)
  assert.equal(data.subs[0].price,20)
  assert.equal(data.subs[0].quotas.length,0)
  const edited=withoutReadings({...data,projects:[{name:'test',id:'1',color:'blue',icon:'box',description:'',progress:20,updatedAt:start}]},links)
  assert.deepEqual(dataSchema.parse(edited).subs,base.subs)
  assert.equal(edited.projects[0].progress,20)
  const restored={...emptyLedger(),subs:[{...tracked,name:'from backup'}]}
  assert.deepEqual(withoutReadings(restored,links),restored)
})

test('device polling sees a compact refresh request and old computers cannot revive an erased feed',async()=>{
  const db=setup()
  const watch=()=>{
    const req=syncRequest('owner')
    return new Request(req.url+'?watch=1',{headers:req.headers})
  }
  const call=(body:unknown,at:number)=>liveAPI(syncRequest('owner',body),db,at)
  const refresh={action:'refresh',device}
  await call(pairing,start)
  await call(upload,start+10)
  await call(refresh,start+10000)
  assert.equal((await (await liveAPI(watch(),db,start+12000)).json()).requestedAt,0)
  await call(refresh,start+20000)
  const value=await (await liveAPI(watch(),db,start+21000)).json()
  assert.deepEqual(value,{device,serverTime:start+21000,receivedAt:start+10,requestedAt:start+20000})
  await call({action:'disconnect',device},start+22000)
  assert.equal((await call(refresh,start+25000)).status,409)
  assert.equal((await call(upload,start+26000)).status,409)
  assert.equal((await (await liveAPI(watch(),db,start+28000)).json()).device,null)
  const noHeader=watch()
  noHeader.headers.delete('X-QuotaFlow')
  assert.equal((await liveAPI(noHeader,db,start+30000)).status,403)
})

test('optional plan and price persist independently from the automatic readings and keep manual windows',async()=>{
  const db=setup(),feed=acceptReport(emptyFeed(device,start),sample,start)
  const base={...emptyLedger(),subs:[preset('codex',start)]}
  const {links}=projectFeed(base,feed,start)
  const plan={name:'Subscription',plan:'Pro',price:24,currency:'USD' as const,billing:'month' as const}
  const codex=savePlan(base,links.get(base.subs[0].id)!,plan)
  const edited=savePlan(codex,links.get('qf_live_gemini')!,{...plan,name:'Google AI'})
  assert.deepEqual(edited.subs[0].quotas,base.subs[0].quotas)
  assert.equal(edited.subs[0].price,24)
  assert.equal(edited.livePlans?.gemini?.price,24)
  assert.equal(edited.subs.length,1)
  assert.equal((await ledgerAPI(request('owner',{rev:0,ledger:edited}),db)).status,200)
  const ledger=(await (await ledgerAPI(request('owner'),db)).json()).ledger
  assert.deepEqual(ledger,edited)
  assert.equal(projectFeed(ledger,feed,start).data.subs[1].price,24)
  assert.equal(JSON.stringify(ledger).includes(device),false)
})

test('a delayed reset survives expired readings, omitted buckets and duplicate old provider data',async()=>{
  const db=setup()
  const send=async(body:unknown,offset:number)=>{
    const result=await liveAPI(syncRequest('alice',body),db,start+offset)
    assert.equal(result.status,200)
    return (await (await liveAPI(syncRequest('alice'),db,start+offset)).json()).feed as LiveFeed
  }
  await send(pairing,0)
  await send(upload,200)
  const delayed=structuredClone(sample)
  delayed.codex.windows[0].left=0
  assert.equal((await send({...upload,report:delayed},61000)).events.length,0)
  const omitted=structuredClone(delayed)
  omitted.codex.windows.shift()
  const without=await send({...upload,report:omitted},68000)
  assert.equal(without.codex!.windows.length,1)
  assert.ok(!('history' in without))
  const after=structuredClone(sample)
  after.codex.windows[0].next=start+5*3600000
  after.codex.windows[0].left=95
  const updated=await send({...upload,report:after},76000)
  assert.equal(updated.events.length,1)
  assert.deepEqual(updated.events[0],{provider:'codex',group:'codex',id:'primary',at:start+60000,before:50})
  assert.equal(updated.codex!.windows[0].resets,1)
  const hidden=await send({...upload,report:omitted},83000)
  assert.equal(projectFeed(emptyLedger(),hidden,start+83000).links.get('qf_live_codex')!.count,1)
  await send({...upload,report:delayed},90000)
  const restored=await send({...upload,report:after},99000)
  assert.equal(restored.events.length,1)
  assert.equal(restored.codex!.windows[0].resets,1)
  await send({action:'disconnect',device},106000)
  await send(pairing,107000)
  const clean=await send({...upload,report:after},108000)
  assert.equal(clean.events.length,0)
  assert.equal(clean.codex!.windows[0].resets,0)
})

test('expired first reading cannot create a historical reset before pairing',()=>{
  const invalid=acceptReport(emptyFeed(device,start+70000),sample,start+70000)
  const after=structuredClone(sample)
  after.codex.windows[0].next=start+5*3600000
  assert.equal(acceptReport(invalid,after,start+80000).events.length,0)
})

test('an unused Gemini window retains the reported estimate without scheduling it or counting time offline',()=>{
  const full=(at:number):QuotaReport=>({
    codex:{...sample.codex,windows:[{...sample.codex.windows[1],left:68,id:'primary',next:start+6*86400000}]},
    gemini:{...sample.gemini,windows:[300,10080].map(minutes=>({
      group:'gemini',id:'m'+minutes,minutes,left:100,amount:null,next:at+minutes*60000-2100,
    }))}
  })
  const reading=full(start)
  const initial=acceptReport(emptyFeed(device,start),reading,start)
  const {data,links}=projectFeed(emptyLedger(),initial,start)
  const stats=dashboardStats(data,start,links,initial)
  assert.deepEqual(stats.active.map(v=>v.remaining),[68,100])
  assert.deepEqual(stats.planned.filter(p=>p.next!==null).map(p=>p.sub.provider),['codex'])
  assert.equal(stats.warning.length,0)
  assert.equal(stats.availableCount,2)
  assert.equal(stats.views.find(v=>v.sub.provider==='gemini')!.nearest.q.next,null)
  const old=initial.gemini!.windows
  assert.equal(old[0].next,reading.gemini.windows[0].next)
  assert.ok(old.every(w=>isResetEstimate(w,initial.gemini!.at)))
  assert.equal(isResetEstimate({...old[0],left:99.9},start),false)
  assert.equal(isResetEstimate({...old[0],group:'codex'},start),false)
  assert.equal(isResetEstimate({...old[0],next:null},start),false)
  assert.equal(isResetEstimate(old[0],start+120000),false)
  const history=resetHistory(old.map(({group,id,left,next,resets})=>({provider:'gemini',group,id,left,next,resets})))
  const after=start+8*86400000
  const woke=acceptReport(initial,full(after),after,history)
  assert.deepEqual(woke.events,[])
  assert.deepEqual(woke.gemini!.windows.map(w=>w.resets),[0,0])
  const active=full(after+60000)
  active.gemini.windows[0].left=85
  active.gemini.windows[0].next=after+3600000
  const used=acceptReport(woke,active,after+60000,history)
  const restored=acceptReport(used,full(after+3610000),after+3610000,history)
  assert.deepEqual(restored.events,[{provider:'gemini',group:'gemini',id:'m300',at:after+3600000,before:85}])
  const stillFull=acceptReport(restored,full(after+86400000),after+86400000,history)
  assert.equal(stillFull.events.length,1)
  assert.equal(stillFull.gemini!.windows[0].resets,1)
})
