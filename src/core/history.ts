import type {Ledger,Project,Session,Subscription} from './schema'
import {dateStamp} from './quota'

export type Thread={id:string;provider:'codex'|'chatgpt'|'claude';at:number;title:string}
type Row=Record<string,unknown>
const record=(value:unknown):Row=>value && typeof value==='object'&&!Array.isArray(value)?value as Row:{}
const names={codex:'Codex',chatgpt:'ChatGPT',claude:'Claude'}
const text=(v:unknown)=>typeof v==='string'?v.replace(/[\u0000-\u001f\s]+/g,' ').trim().slice(0,180):''
export const threadTitle=(row:Thread)=>row.title||names[row.provider]+' 会话 · '+dateStamp(row.at)

// Select only explicit titles, session IDs and timestamps. Neither prompts,
// responses, tool output, working directories nor credentials enter the ledger.
function extract(row:Row,now:number):Thread|null{
  let id:unknown, value:unknown, title='', provider:Thread['provider']
  if(row.type==='session_meta'){
    const m=record(row.payload)
    provider='codex';id=m.id;title=text(m.thread_name??m.title);value=m.timestamp??row.timestamp
  }else if(typeof row.thread_name==='string'&&row.id){
    provider='codex';id=row.id;title=text(row.thread_name);value=row.created_at??row.updated_at
  }else if(row.sessionId && ['user','assistant','custom-title'].includes(String(row.type)) && !row.isSidechain){
    provider='claude';id=row.sessionId;title=text(row.customTitle);value=row.timestamp
  }else if(row.uuid && row.created_at && (Array.isArray(row.chat_messages)||typeof row.name==='string')){
    provider='claude';id=row.uuid;title=text(row.name);value=row.created_at
  }else if(row.create_time && (row.conversation_id||row.id) && ('title' in row||row.mapping)){
    provider='chatgpt';id=row.conversation_id??row.id;title=text(row.title);value=row.create_time
  }else return null
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{4,64}$/.test(id))return null
  // Claude Code's custom-title event can follow its timestamped messages.
  const t=typeof value==='number'?Math.round(value<1e11?value*1000:value):typeof value==='string'?Date.parse(value):NaN
  const at=Number.isFinite(t)&&t>=946684800000&&t<=now?t:0
  if(!at&&!(provider==='claude'&&row.type==='custom-title'&&title))return null
  return {id:'hist_'+provider+'_'+id,provider,at,title}
}

export function mergeThreads(rows:Thread[]){
  const map=new Map<string,Thread>()
  for(const row of rows){
    const prev=map.get(row.id)
    const earliest=!prev?.at?row.at:!row.at?prev.at:Math.min(prev.at,row.at)
    map.set(row.id,{...row,at:earliest,title:row.title||prev?.title||''})
  }
  return Array.from(map.values()).filter(r=>r.at>0).sort((a,b)=>b.at-a.at)
}

export function parseHistory(raw:string,now=Date.now()):Thread[]{
  if(raw.length>24*1024*1024)throw new Error('每个会话文件最多 24 MB')
  const rows:Thread[]=[]
  const take=(item:unknown)=>{
    const thread=extract(record(item),now)
    if(thread)rows.push(thread)
  }
  const source=raw.trim()
  try{
    const doc=JSON.parse(source)
    if(Array.isArray(doc))doc.forEach(take)
    else if(Array.isArray(doc?.conversations))doc.conversations.forEach(take)
    else take(doc)
  }catch{
    // Parse a single JSONL record at a time, ignoring truncated final events.
    if(source.startsWith('['))return []
    for(const line of source.split(/\r?\n/)){
      if(!/(?:session_meta|sessionId|thread_name|create_time|chat_messages)/.test(line))continue
      try{take(JSON.parse(line))}catch{continue}
    }
  }
  return mergeThreads(rows)
}

export function addHistory(data:Ledger,rows:Thread[],sub:Subscription,project?:Project){
  const known=new Set(data.sessions.map(s=>s.id))
  const incoming=mergeThreads(rows).filter(t=>!known.has(t.id))
  if(!incoming.length)throw new Error('没有新的会话可导入')
  if(incoming.length+known.size>30000)throw new Error('会话总数不能超过 30,000 条，请减少选择数量')
  const additions=incoming.map((t):Session=>({
    id:t.id,title:threadTitle(t),at:t.at,note:'',link:'',minutes:0,amounts:[],
    subId:sub.id,subName:sub.name,provider:sub.provider,projectId:project?.id??null,projectName:project?.name??''
  }))
  return {...data,sessions:[...additions,...data.sessions].sort((a,b)=>b.at-a.at)}
}
