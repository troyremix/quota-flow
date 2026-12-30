import test from 'node:test'
import assert from 'node:assert/strict'
import {dataSchema,emptyLedger} from '../src/core/schema'
import {emptyCatalog,updateCatalog,type ModelItem} from '../src/core/telemetry'
import {commonLevels,homeModels,libraryModels,searchModels,seriesOf,togglePin} from '../src/core/modelLibrary'

const item=(id:string,name:string,efforts:string[]=[],primary=false):ModelItem=>({id,name,efforts,primary})
const make=(items:ModelItem[])=>updateCatalog(emptyCatalog(),{status:'ok',items},5000,'codex')
const codex=[
  item('a1','GPT-1.1-Astra',['medium','low','high'],true),
  item('a2','GPT-1 Astra',['low','medium','high']),
  item('s1','GPT-1.2-Sol',['low','medium','high']),
  item('future','Family Z / V2',[]),
]
const rows=libraryModels('codex',make(codex),5001)
test('explicit versions share a series while preserving every original selector and title',()=>{
  assert.deepEqual(seriesOf(rows).map(group=>group.map(m=>m.key)),[['a1','a2'],['s1'],['future']])
  assert.deepEqual(rows.map(m=>m.title),codex.map(m=>m.name))
  assert.deepEqual(rows.map(m=>m.version),['GPT-1.1','GPT-1','GPT-1.2',''])
  assert.equal(rows[3].series,'Family Z / V2')
  assert.deepEqual(commonLevels(rows),[])
  assert.deepEqual(commonLevels(rows.slice(0,3)),['low','medium','high'])
  assert.deepEqual(searchModels(rows,'aStRa 1.1').map(m=>m.key),['a1'])
  assert.deepEqual(searchModels(rows,'future').map(m=>m.key),['future'])
  assert.deepEqual(searchModels(rows,'missing'),[])
  assert.deepEqual(seriesOf([]),[])
})
test('Antigravity uses only observed variants and a single stable key across variant changes',()=>{
  const variants=[item('aa-xhigh','Neon (XHigh)'),item('aa-high','Neon (High)'),item('bb-low','Helium (Medium)')]
  const snapshot=updateCatalog(emptyCatalog(),{status:'ok',items:variants},5000,'gemini')
  const list=libraryModels('gemini',snapshot,5001)
  assert.equal(list.length,2)
  assert.deepEqual(list[0].levels,['high','xhigh'])
  assert.deepEqual(list[0].variants.map(m=>m.id),['aa-high','aa-xhigh'])
  assert.equal(list[1].key,'bb-low')
  assert.deepEqual(list[1].levels,[])
  assert.equal(searchModels(list,'AA-XHIGH')[0].key,'aa')
  const newer=updateCatalog(snapshot,{status:'ok',items:[item('aa-medium','Neon (Medium)')]},5100,'gemini')
  const featured=homeModels(libraryModels('gemini',newer,5101),['aa'])
  assert.equal(featured.pinned,true)
  assert.deepEqual(featured.items[0].levels,['medium'])
})
test('home shows two examples until pinned, drops missing entries, and never marks fallbacks as pinned',()=>{
  assert.deepEqual(homeModels(rows,[]).items.map(m=>m.key),['a1','s1'])
  assert.deepEqual(homeModels([],['old']),{pinned:false,items:[]})
  assert.equal(homeModels(rows,['old']).pinned,false)
  assert.deepEqual(homeModels(rows,['old','a2']).items.map(m=>m.key),['a2'])
  assert.deepEqual(togglePin(rows,['old','a1'],'s1'),['a1','s1'])
  assert.deepEqual(togglePin(rows,['a2','a1'],'s1'),['a2','s1'])
  assert.deepEqual(togglePin(rows,['a1','s1'],'a1'),['s1'])
  assert.deepEqual(togglePin(rows,[],'missing'),[])
})
test('model preferences are optional, bounded and survive ledger validation without storing a catalog',()=>{
  const read=(value:unknown)=>dataSchema.safeParse({...emptyLedger(),modelLibrary:value})
  assert.equal(read(undefined).success,true)
  const pref={view:'gallery',codex:['gpt-1-a','gpt-1.3-sol'],gemini:['gemini-4-neon']}
  assert.deepEqual(read({...pref,items:codex}).data?.modelLibrary,pref)
  for(const p of [{view:'other'},{codex:['a','a']},{codex:['a','b','c']},{gemini:['a/b']},{gemini:['sk-rejected']}]){
    assert.equal(read(p).success,false)
  }
})
