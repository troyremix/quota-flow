import assert from 'node:assert/strict'
import test from 'node:test'
import {addHistory,mergeThreads,parseHistory,threadTitle} from '../src/core/history'
import {dataSchema,emptyLedger} from '../src/core/schema'
import {preset} from '../src/core/catalog'
import {overview} from '../src/core/quota'

const at=Date.parse('2026-01-29T14:30:23Z')
const now=at+1_000_000
const event=(...rows:unknown[])=>rows.map(t=>JSON.stringify(t)).join('\n')
const iso=new Date(at).toISOString()

test('exported chat metadata excludes the original messages and credentials',()=>{
  const item={id:'chat-one',title:'写作计划',create_time:at/1000,mapping:{message:'secret prompt'},access_token:'secret key'}
  const chats=parseHistory(JSON.stringify([item,{...item,create_time:(now+500)/1000,id:'in-future'}]),now)
  assert.deepEqual(chats,[{id:'hist_chatgpt_chat-one',provider:'chatgpt',title:'写作计划',at}])
  const claude=parseHistory(JSON.stringify([{uuid:'cld1',name:'研究计划',created_at:iso,chat_messages:['secret prompt']}]),now)
  assert.deepEqual(claude,[{id:'hist_claude_cld1',provider:'claude',title:'研究计划',at}])
  assert.deepEqual(parseHistory('{"credentials":"secret key"}',now),[])
  assert.deepEqual(parseHistory('{"title":"no known ID or time"}',now),[])
  assert.deepEqual(parseHistory('{"id":"x","thread_name":"N","created_at":"bad"}',now),[])
})
test('Codex session index and log match without storing conversation bodies',()=>{
  const log=event({type:'session_meta',payload:{id:'sess-0001',timestamp:iso,cwd:'sensitive path'}},{role:'user',content:'sensitive text'})
  const chat=parseHistory(log,now)
  assert.equal(chat.length,1)
  assert.ok(threadTitle(chat[0]).startsWith('Codex 会话'))
  assert.equal(JSON.stringify(chat).includes('sensitive'),false)
  const index=parseHistory(event({id:'sess-0001',thread_name:'正式标题',updated_at:new Date(now).toISOString()}),now)
  assert.deepEqual(mergeThreads([...index,...chat]),[{id:'hist_codex_sess-0001',provider:'codex',title:'正式标题',at}])
})
test('Claude Code events are folded into a single thread, excluding sidechains',()=>{
  const log=event({type:'user',sessionId:'thread1',timestamp:iso,message:{content:'private'}},
    {type:'assistant',sessionId:'thread1',timestamp:new Date(now).toISOString()},
    {type:'custom-title',sessionId:'thread1',customTitle:'更新部署配置'},
    {type:'assistant',sessionId:'thread2',timestamp:iso,isSidechain:true})
  assert.deepEqual(parseHistory(log+'\n{"truncated":',now),[{id:'hist_claude_thread1',provider:'claude',at,title:'更新部署配置'}])
})
test('history imports are idempotent and never deduct quota or alter project progress',()=>{
  const sub=preset('chatgpt',now)
  sub.quotas[0].used=40
  const project={id:'p-1',icon:'box' as const,color:'blue' as const,name:'写作',description:'',progress:67,updatedAt:now}
  const data={...emptyLedger(),subs:[sub],projects:[project]}
  const list=parseHistory(JSON.stringify([{id:'chat-001',title:'记录',create_time:at/1000}]),now)
  const after=dataSchema.parse(addHistory(data,[...list,...list],sub,project))
  assert.equal(after.sessions.length,1)
  assert.equal(after.sessions[0].projectName,project.name)
  assert.equal(after.projects[0].progress,67)
  assert.deepEqual(after.sessions[0].amounts,[])
  assert.equal(overview(sub,after.sessions).remaining,60)
  assert.throws(()=>addHistory(after,list,sub),/没有新的会话/)
})
