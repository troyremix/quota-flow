import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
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
  assert.equal((await ledgerAPI(request('alice',{rev:0,ledger:{pad:'x'.repeat(1800000)}}),db)).status,413)
})
test('only a complete, bounded static release can be served by the private gateway',async()=>{
  const {validRelease}=await import('../worker/release')
  const assets={
    '/index.html':['text/html;charset=utf-8','YWJj'],
    '/sw.js':['text/javascript;charset=utf-8','YWJj'],
    '/manifest.webmanifest':['application/manifest+json','YWJj'],
  }
  const release={format:1,revision:'f'.repeat(40),assets}
  assert.equal(validRelease(release),true)
  assert.equal(validRelease({...release,assets:{}}),false)
  assert.equal(validRelease({...release,format:2}),false)
  assert.equal(validRelease({...release,assets:{...assets,'/api/ledger':['text/html','YWJj']}}),false)
  assert.equal(validRelease({...release,assets:{...assets,'/assets/a.js':['text/html\nTest','YWJj']}}),false)
})
