import {useState} from 'react'
import {FileUp} from 'lucide-react'
import {useApp} from '../context'
import {dateStamp} from '../core/quota'
import {catalog} from '../core/catalog'
import {privateSync} from '../core/storage'
import {addHistory,mergeThreads,parseHistory,threadTitle,type Thread} from '../core/history'
import {ErrorLine,SaveFooter,Select,Sheet} from './kit'

export function HistoryImport(){
  const {data,route,space,save}=useApp()
  const [threads,show]=useState<Thread[]>([])
  const [limit,more]=useState(30)
  const [subId,choose]=useState(route.subId||'')
  const [projectId,assign]=useState(route.projectId||'')
  const [selection,select]=useState(new Set<string>())
  const [busy,reading]=useState(false)
  const [error,fail]=useState('')
  const [message,info]=useState('')
  const sub=data.subs.find(s=>s.id===subId)
  const project=data.projects.find(p=>p.id===projectId)
  async function read(files:File[]){
    if(!files.length||busy)return
    fail('');info('');reading(true);show([]);select(new Set());more(30)
    try{
      if(files.length>100 || files.some(f=>f.size>24*1024*1024) || files.reduce((n,f)=>n+f.size,0)>64*1024*1024)
        throw new Error('每次最多 100 个文件，每个文件不超过 24 MB，合计不超过 64 MB。')
      const rows:Thread[]=[]
      let unrecognized=0
      for(const file of files){
        const list=parseHistory(await file.text())
        if(!list.length)unrecognized++
        for(const row of list)rows.push(row)
      }
      const merged=mergeThreads(rows)
      if(!merged.length)throw new Error('没有识别到带时间的会话，请检查文件类型与内容。')
      if(new Set(merged.map(s=>s.provider)).size>1)throw new Error('请按服务分批导入，分别选择对应的订阅。')
      const existing=new Set(data.sessions.map(s=>s.id))
      const candidates=merged.filter(t=>!existing.has(t.id))
      const match=data.subs.find(s=>s.provider===merged[0].provider && s.id===subId)||
        data.subs.find(s=>s.provider===merged[0].provider&&!s.paused)||data.subs.find(s=>s.provider===merged[0].provider)
      choose(match?.id||'')
      show(candidates)
      select(new Set(candidates.map(t=>t.id)))
      info('识别到 '+merged.length+' 次会话，已跳过 '+(merged.length-candidates.length)+' 条重复记录。'+(unrecognized?'另有 '+unrecognized+' 个文件未识别。':''))
    }catch(e){fail((e as Error).message||'无法读取文件')}
    finally{reading(false)}
  }
  function submit(){
    if(!sub)throw new Error('请选择保存到哪个订阅')
    const rows=threads.filter(t=>selection.has(t.id))
    return save(addHistory(data,rows,sub,project),'已导入 '+rows.length+' 次会话')
  }
  return <Sheet title="导入会话" subtitle={space==='demo'?'示例空间':'我的空间'} foot={threads.length>0&&
    <SaveFooter onSave={submit} disabled={busy||!selection.size||!sub} label={'导入 '+selection.size+' 条'}/>}>
    <div className="form-grid">
      <div className="field-card form-grid">
        <label className="file-btn text-btn history-picker"><FileUp size={19}/>{busy?'正在读取…':threads.length?'重新选择文件':'选择会话文件'}
          <input type="file" aria-label="选择会话文件" accept=".json,.jsonl" multiple disabled={busy} onChange={e=>{
            const files=Array.from(e.target.files||[]);e.target.value='';void read(files)
          }}/>
        </label>
        {!threads.length&&<p className="hint">支持 ChatGPT 或 Claude 导出的 conversations.json、Codex 会话日志或 session_index.jsonl，以及 Claude Code 会话 JSONL。可多选同一服务的文件。</p>}
        <p className="hint">只保存标题、时间和去重标识。原始对话不会上传，也不会重复扣减额度。{privateSync&&space==='personal'?'选中的记录将同步至个人空间。':''}</p>
      </div>
      <ErrorLine text={error}/>
      {message&&<p role="status" className="hint">{message}</p>}
      {threads.length>0&&<>
        <div className="pair">
          <label>归属订阅<Select value={sub?.id||''} onChange={e=>choose(e.target.value)}>
            <option value="">请选择</option>
            {data.subs.map(s=><option key={s.id} value={s.id}>{s.name} {s.plan}</option>)}
          </Select></label>
          <label>关联项目<Select value={project?.id||''} onChange={e=>assign(e.target.value)}>
            <option value="">无关联项目</option>
            {data.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </Select></label>
        </div>
        {sub&&threads[0].provider!==sub.provider&&<p className="hint">文件来自 {catalog[threads[0].provider].name}，请核对归属订阅。</p>}
        <div>
          <div className="form-between"><h3>已选 {selection.size} / {threads.length}</h3>
            <button className="text-btn" onClick={()=>select(selection.size===threads.length?new Set():new Set(threads.map(t=>t.id)))}>
              {selection.size===threads.length?'取消全选':'全选'}</button></div>
          {threads.slice(0,limit).map(t=><label className="history-line" key={t.id}>
            <input type="checkbox" checked={selection.has(t.id)} onChange={()=>select(prev=>{
              const next=new Set(prev);if(!next.delete(t.id))next.add(t.id);return next
            })}/>
            <span>{threadTitle(t)}<small>{new Date(t.at).getFullYear()}/{dateStamp(t.at)}</small></span>
          </label>)}
          {limit<threads.length&&<button className="load-more" onClick={()=>more(limit+30)}>加载更多</button>}
        </div>
      </>}
    </div>
  </Sheet>
}
