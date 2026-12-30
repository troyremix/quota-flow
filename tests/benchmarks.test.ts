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
import {benchmarksAPI,cachedBoard,publicIntelligence} from '../worker/benchmarks'
import {publishedIDs,readDirectory,readOfficial} from '../worker/publicSpecs'
import {identity,lookupSpec,mergeProfiles,profileSchema} from '../src/core/publicModels'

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
    rows:[{id:anchor,level:'max',rank:2,range:[1,3],score:1519.72,samples:125},
      {id:anchor+'-pro',level:'max',rank:3,range:[1,3],score:1519.72,samples:125}]})
  assert.equal(scoresFor([b],anchor)[0].rows.length,1)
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

const fresh='gpt-9.7-quartz',checked='2026-12-30'
const doc='Model ID: `'+fresh+'`\n- Input modalities: text, image, audio\n- Output modalities: video\n## Supported tools\n- video_read\n## Unsupported tools\n- computer_use'
const googleID='gemini-9-comet'
const google='<table><th>Model code</th><th>`'+googleID+'`</th>\n**Inputs**\nText, Image, Video, Audio, and PDF\n**Outputs**\nAudio\n[**Code execution**](/tools) Supported\n[**Computer use**](/tools) Not supported\n</table>'
const directory=JSON.stringify({data:['openai/'+fresh,'google/'+fresh,'evil/'+fresh,'openai/'+fresh+':free'].map(id=>({
  id,architecture:{input_modalities:['text','image','file'],output_modalities:['video']},
}))})
test('only public exact model IDs join scores, rejecting duplicates, lookalikes and a different vendor',()=>{
  assert(!modelSpec(fresh))
  assert.equal(identity('claude-future-7-2')?.id,'claude-future-7.2')
  for(const key of ['gpt-a/secret','gpt-..-data','Gemini-next?key','gpt-7-latest','orchestrator-gpt-7','gpt-7:free'])assert(!identity(key))
  const next={...arenaRow,modelDisplayName:'GPT-9.7 Quartz (High)'}
  const board=parseScores(arena({entries:[arenaRow,next,{...next,modelOrganization:'Google'}]}),'coding')
  assert.equal(scoresFor([board],fresh)[0].main.level,'high')
  assert.deepEqual(scoresFor([board],fresh+'-preview'),[])
  assert.deepEqual(scoresFor([parseScores(arena({entries:[arenaRow,next,next]}),'coding')],fresh),[])
  assert.deepEqual(publishedIDs('OpenAI','[](/api/docs/models/'+fresh+'.md) [](https://evil.test/a) [](/api/docs/models/gemini-x.md) [](/api/docs/models/gpt-../../a.md)'),[fresh])
})
test('official pages separate tools from inputs, require the exact ID and fail closed on unknown declarations',()=>{
  const spec=readOfficial(fresh,doc,checked)!
  assert.deepEqual(spec.inputs,['text','image','audio'])
  assert.deepEqual(spec.tools,['视频理解'])
  assert(!readOfficial(fresh+'-mini',doc,checked))
  assert(!readOfficial(fresh,doc.replace('image','video (output only)'),checked))
  const gem=readOfficial(googleID,google,checked)!
  assert.deepEqual(gem.inputs,['text','image','audio','video','pdf'])
  assert.deepEqual(gem.tools,['代码执行'])
  assert(!readOfficial(googleID+'-preview',google,checked))
  assert.deepEqual(readOfficial('claude-future-7.2','Model ID: `claude-future-7-2`\n| Input → output | Text and images → text |',checked)?.inputs,['text','image'])
  const list=readDirectory(directory,checked)
  assert.deepEqual(list,[{id:fresh,via:'openrouter',checked,tools:[],inputs:['text','image']}])
  assert.equal(lookupSpec(fresh,list)?.source,'https://openrouter.ai/openai/'+fresh)
  assert(!profileSchema.safeParse({...list[0],source:'https://evil.test'}).success)
  assert(!profileSchema.safeParse({...list[0],tools:['网页搜索']}).success)
  assert.equal(lookupSpec(fresh,mergeProfiles([spec],list,now))?.source,'https://developers.openai.com/api/docs/models/'+fresh)
  assert(!lookupSpec(fresh,mergeProfiles([],[{...spec,checked:'2099-01-01'}],now)))
})
test('discovery bypasses a warm cache on a new family, upgrades directory entries and backfills later scores',async t=>{
  const {db,sql}=storage()
  let announced=false,ranked=false
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    calls.push(url)
    if(url===boardURL('coding'))return new Response(ranked?arena({entries:[arenaRow,{...arenaRow,modelDisplayName:'GPT-9.7 Quartz (Max)'},{...arenaRow,modelOrganization:'Unrelated'}]}):arena())
    if(url==='https://openrouter.ai/api/v1/models')return new Response(directory)
    if(url==='https://developers.openai.com/api/docs/models.md')return new Response(announced?'[](/api/docs/models/'+fresh+'.md)':'')
    if(url==='https://developers.openai.com/api/docs/models/'+fresh+'.md')return new Response(doc)
    if(url==='https://aistudio.google.com/docs/models')return new Response('[](/docs/models/'+googleID+')')
    if(url==='https://aistudio.google.com/docs/models/'+googleID)return new Response(google)
    return new Response('',{status:init.credentials==='omit'?503:403})
  })
  const first=await publicIntelligence(db,now)
  assert.equal(lookupSpec(fresh,first.profiles)?.via,'openrouter')
  assert.equal(lookupSpec(googleID,first.profiles)?.via,'official')
  const count=calls.length
  assert.deepEqual(await publicIntelligence(db,now+30000,true),first)
  assert.equal(calls.length,count)
  announced=true
  const rapid=await Promise.all([publicIntelligence(db,now+300000,true),publicIntelligence(db,now+300000,true)])
  const second=rapid.find(r=>r.profiles.some(p=>p.id===fresh&&p.via==='official'))!
  assert.equal(calls.filter(u=>u===boardURL('coding')).length,2)
  assert.equal(calls.filter(u=>u.endsWith(fresh+'.md')).length,1)
  assert.deepEqual(lookupSpec(fresh,second.profiles)?.tools,['视频理解'])
  assert.deepEqual(scoresFor(second.boards,fresh),[])
  ranked=true
  const late=await publicIntelligence(db,now+2*86400000)
  assert.equal(scoresFor(late.boards,fresh)[0].main.rank,2)
  const headers={'oai-authenticated-user-id':'person','X-QuotaFlow':'1'}
  const legacy=await benchmarksAPI(new Request('https://test.example/api/benchmarks',{headers}),db,now+2*86400000)
  assert.deepEqual(boardsSchema.parse(await legacy.json())[0].rows.map(r=>r.id),[anchor])
  sql.close()
})
