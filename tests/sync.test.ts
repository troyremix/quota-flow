import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {ledgerAPI,type Database} from '../worker/api'
import {emptyLedger} from '../src/core/schema'
import {preset} from '../src/core/catalog'

function setup(){
  const sql=new DatabaseSync(':memory:')
  sql.exec(readFileSync('drizzle/0000_ledgers.sql','utf8'))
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
