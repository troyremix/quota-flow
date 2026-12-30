import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {boardSchema,boardsSchema,boardURL,categories,mergeBoards,scoresFor,terminalTitle,type Board} from '../src/core/benchmarks'
import {modelSpec,supportedSpecs} from '../src/core/modelSpecs'
import {exampleModels} from '../src/core/demo'
import {libraryModels} from '../src/core/modelLibrary'
import type {Database} from '../worker/api'
import {parseScores} from '../worker/scoreSource'
import {benchmarksAPI,cachedBoard} from '../worker/benchmarks'

const boards=boardsSchema.parse(JSON.parse(readFileSync('src/core/scoreSnapshot.json','utf8')))
const now=Date.parse('2026-12-30T12:00:00Z')
const anchor='gpt-6.3-astra'
const arenaRow={rank:2,rankUpper:1,rankLower:3,modelDisplayName:'GPT-6.3 Astra (Max)',rating:1519.72,votes:125,modelOrganization:'OpenAI'}
function html(data:unknown){
  const line='3:'+JSON.stringify(data)+'\n'
  return [line.slice(0,52),line.slice(52)].map(s=>'<script>self.__next_f.push('+JSON.stringify([1,s])+')</script>').join('')
}
function arena(extra={}){
  return html({leaderboard:{arenaSlug:'text',leaderboardSlug:'coding',params:{category:'coding',styleControl:true},
    entries:[{...arenaRow,rank:1,modelOrganization:'Unrelated'},arenaRow,{...arenaRow,rank:3,modelDisplayName:'GPT-6.3 Astra Pro (Max)'}],
    totalModels:3,voteCutoffISOString:'2026-12-24T23:00:00Z',...extra},plots:[]})
}
const trial={
  leaderboard_id:'edition',rank:2,status:'display',
  metadata:{model_display:{label:'GPT-6.3 Astra'},model_org:{label:'OpenAI'},agent_display:{label:'Codex'},reasoning_effort:'max'},
  metrics:{accuracy:64.535,n_trials:330,accuracy_ci95_half_width:2.4},
}
function terminal(edition=terminalTitle){
  return html({leaderboard:{id:'edition',title:edition,package:'terminal-bench/terminal-bench',visibility:'public',updated_at:'2026-12-22T10:22:00Z'},
    rows:[{...trial,rank:1,metadata:{...trial.metadata,agent_display:{label:'Other program'}}},trial,
      {...trial,metadata:{...trial.metadata,reasoning_effort:'low'}}]})
}
function storage(){
  const sql=new DatabaseSync(':memory:')
  sql.exec(readFileSync('drizzle/0005_benchmarks.sql','utf8'))
  const db:Database={prepare(query){
    const stmt=sql.prepare(query)
    return {bind(...args){return {
      bind(){throw Error('Already bound')},
      async first<T>(){return stmt.get(...args) as T??null},
      async run(){return {meta:{changes:Number(stmt.run(...args).changes)}}},
    }},first(){throw Error('Missing key')},run(){throw Error('Missing key')}}
  }}
  return {db,sql}
}
test('offline tables use canonical identifiers and preserve every public demo model',()=>{
  assert.deepEqual(boards.map(b=>b.category),[...categories])
  for(const spec of supportedSpecs){
    assert.equal(modelSpec(spec.id),spec)
    assert.equal(new URL(spec.source).protocol,'https:')
    assert.equal(new Set(spec.inputs).size,spec.inputs.length)
  }
  for(const key of ['codex','gemini'] as const){
    for(const m of libraryModels(key,exampleModels(key),now)){
      const spec=modelSpec(m.key)!
      assert(spec,m.key)
      const results=scoresFor(boards,spec.id)
      assert(results.some(s=>s.category==='text'))
      assert(results.some(s=>s.category==='coding'))
    }
  }
})
test('capabilities match versions and distinguish native video, tool-based video and unrelated selectors',()=>{
  const astra=modelSpec(anchor)!
  assert.deepEqual(astra.inputs,['text','image','audio'])
  assert(astra.tools.includes('视频理解'))
  assert(!modelSpec('gpt-6.2-astra')!.inputs.includes('audio'))
  assert(!modelSpec('gpt-6.2-astra')!.tools.includes('视频理解'))
  assert(modelSpec('gemini-4-neon')!.inputs.includes('video'))
  assert.equal(modelSpec('claude-opus-5-5'),modelSpec('claude-opus-5.5'))
  for(const name of ['gpt-6.3-astra-pro','gpt-6.3-astra-latest','gemini-4','orchestrator-gemini-4-neon','demo-neon','__proto__','gemini-4-carbon-low']){
    assert.equal(modelSpec(name),undefined)
    assert.deepEqual(scoresFor(boards,name),[])
  }
})
test('Arena uses the named category and source ranks, including unmatched competitors in totals',()=>{
  const b=parseScores(arena(),'coding')
  assert.deepEqual(b,{category:'coding',total:3,date:'2026-12-24',
    rows:[{id:anchor,level:'max',rank:2,range:[1,3],score:1519.72,samples:125}]})
  assert.throws(()=>parseScores(arena(),'vision'))
  assert.throws(()=>parseScores(arena({totalModels:7}),'coding'))
  assert.throws(()=>parseScores(arena({params:{category:'coding',styleControl:false}}),'coding'))
  assert.throws(()=>parseScores('<script>throw new Error()</script>','coding'))
})
test('terminal boards retain distinct test settings and ties, reject other editions and agents',()=>{
  const b=parseScores(terminal(),'terminal')
  assert.equal(b.total,3)
  assert.deepEqual(b.rows.map(r=>[r.level,r.score,r.rank,r.margin]),[['max',64.535,2,2.4],['low',64.535,2,2.4]])
  assert.equal(scoresFor([b],anchor,'low')[0].main.level,'low')
  assert.equal(scoresFor([b],anchor,'medium')[0].main.level,'max')
  assert.throws(()=>parseScores(terminal('Terminal-Bench 5.0'),'terminal'))
  assert.equal(boardSchema.safeParse({...b,rows:[{...b.rows[0],score:101}]}).success,false)
})
test('reject malformed ranks, duplicates, aliases and ratings beyond domain boundaries',()=>{
  const b=parseScores(arena(),'coding'),row=b.rows[0]
  for(const changes of [{rank:0},{rank:4},{range:[3,3]},{range:[1,4]},{score:-1},{samples:0},{level:'ultra'},{id:'unknown'},{href:'data:invalid'}]){
    assert(!boardSchema.safeParse({...b,rows:[{...row,...changes}]}).success)
  }
  assert(!boardSchema.safeParse({...b,rows:[row,row]}).success)
  assert(!boardsSchema.safeParse([b,b]).success)
})
test('updates are board-atomic, never mix dates, fabricate a score or keep dropped competitors',()=>{
  const b=parseScores(arena(),'coding')
  const updated:Board={...b,date:'2026-12-25',rows:[{...b.rows[0],id:'gemini-4-carbon'}]}
  const next=mergeBoards([b],[updated],now)
  assert.deepEqual(scoresFor(next,anchor),[])
  assert.equal(scoresFor(next,'gemini-4-carbon').length,1)
  assert.deepEqual(mergeBoards(next,[b,{...b,date:'2027-01-10'}],now),next)
})
test('shared leaderboard cache limits duplicate fetches, ignores regressions and serves previous snapshots after errors',async t=>{
  const {db,sql}=storage()
  const ref=t.mock.method(globalThis,'fetch',async ()=>new Response(arena()))
  const first=await cachedBoard(db,'coding',now)
  assert.equal(first?.date,'2026-12-24')
  assert.deepEqual(await cachedBoard(db,'coding',now+86400000-1),first)
  assert.equal(ref.mock.callCount(),1)
  ref.mock.mockImplementation(async()=>new Response('rate limited',{status:429}))
  assert.deepEqual(await cachedBoard(db,'coding',now+86400000),first)
  assert.deepEqual(await cachedBoard(db,'coding',now+86500000),first)
  assert.equal(ref.mock.callCount(),2)
  ref.mock.mockImplementation(async()=>new Response(arena({voteCutoffISOString:'2026-12-21T10:00:00Z'})))
  assert.deepEqual(await cachedBoard(db,'coding',now+91000000),first)
  ref.mock.mockImplementation(async()=>new Response(arena({voteCutoffISOString:'2026-12-28T10:00:00Z'})))
  assert.equal((await cachedBoard(db,'coding',now+96000000))?.date,'2026-12-28')
  sql.close()
})
test('catalog queries never disclose personal model IDs, account headers or cookies to score sites',async t=>{
  const {db,sql}=storage()
  const url='https://example.test/api/benchmarks'
  const headers={'oai-authenticated-user-id':'test-person','X-QuotaFlow':'1',cookie:'personal-data'}
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async (input:string,init:RequestInit)=>{
    calls.push(input)
    assert.equal(init.credentials,'omit')
    assert.equal(init.redirect,'error')
    assert(!JSON.stringify(init).match(/test-person|personal-data|oai-authenticated|X-QuotaFlow/))
    if(input===boardURL('terminal'))return new Response(terminal())
    return new Response(arena())
  })
  assert.equal((await benchmarksAPI(new Request(url),db,now)).status,401)
  assert.equal((await benchmarksAPI(new Request(url+'?model=secret',{headers}),db,now)).status,400)
  assert.equal((await benchmarksAPI(new Request(url,{headers,method:'POST'}),db,now)).status,405)
  assert.deepEqual(calls,[])
  const response=await benchmarksAPI(new Request(url,{headers}),db,now)
  assert.deepEqual(calls.sort(),categories.map(boardURL).sort())
  assert.deepEqual(boardsSchema.parse(await response.json()).map(v=>v.category),['coding','terminal'])
  sql.close()
})
