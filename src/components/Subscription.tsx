import {useState} from 'react'
import {Check, ChevronDown, ChevronRight, CircleHelp, ClipboardPaste, FileUp, Pause, Play, Plus, RotateCcw, Trash2} from 'lucide-react'
import {useApp} from '../context'
import {catalog,preset} from '../core/catalog'
import {privateSync} from '../core/storage'
import {currencies,displayPercent,providers,subSchema,unitText,type Provider,type Quota,type Subscription} from '../core/schema'
import {actual,countdown,dateStamp,elapsed,getView,makeQuota,pace,lastUpdate,replaceSubscription,resetWindow,scheduleName} from '../core/quota'
import {draftOf,saveSubscription,setNext} from '../core/edit'
import {applyReadings,parseReadings} from '../core/importer'
import {Bar,Confirm,Edit,ErrorLine,Logo,SaveFooter,Select,Sheet} from './kit'
import {DateBox,NumberBox,QuotaFields,UsageFields} from './Inputs'
import {SessionList} from './Lists'

function validate(s:Subscription){
  if(!s.name.trim())throw new Error('请填写订阅名称')
  for(const q of s.quotas){
    if(!q.title.trim()) throw new Error('请填写每项额度的名称')
    if(!q.unit.trim()||q.cap<=0) throw new Error(q.title+' 的总额度需大于零，并填写单位')
    if(q.used>q.cap||q.used<0) throw new Error(q.title+' 的用量需要在 0 和总额度之间')
    if(!s.paused&&((q.next!==null && (!Number.isFinite(q.next)||q.next<=Date.now())) || (q.period!=='manual'&&q.period!=='once'&&q.next===null)))
      throw new Error('请为「'+q.title+'」选择将来的重置时间')
  }
  if(!subSchema.safeParse(s).success) throw new Error('请检查每项额度的数值和时间')
}

export function SubscriptionEditor({existing}:{existing?:Subscription}){
  const {data,myData,space,save,back,now}=useApp()
  const [target,choose]=useState(existing?space:'personal' as typeof space)
  const [draft,set]=useState(()=>existing?draftOf(data,existing):preset(privateSync?'codex':'claude',now))
  const [more,expand]=useState(false)
  const [deleting,confirm]=useState(false)
  const pickProvider=(id:Provider)=>{
    if(draft.provider===id)return
    if(existing)set({...draft,provider:id})
    else set(preset(id,Date.now()))
  }
  const edit=(q:Quota)=>set({...draft,quotas:draft.quotas.map(w=>w.id===q.id?q:w)})
  const submit=async()=>{
    validate(draft)
    const ledger=target===space?data:myData
    const next=saveSubscription(ledger,{...draft,name:draft.name.trim(),plan:draft.plan.trim()},Date.now())
    await save(next,existing?'已保存订阅':'已添加 '+draft.name,target)
  }
  const remove=()=>save({...data,subs:data.subs.filter(s=>s.id!==draft.id),changes:data.changes.filter(x=>x.subId!==draft.id)},'已删除订阅')
  if(deleting)return <Confirm title="删除订阅？" onConfirm={remove} cancel={()=>confirm(false)}>
    将删除「{draft.name}」和它的额度及重置记录。已保存的会话会保留，项目进度不受影响。
  </Confirm>
  return <Sheet title={existing?'编辑订阅':'添加订阅'} wide
    foot={<SaveFooter label={existing?'保存修改':'添加订阅'} onSave={submit} cancel={back} leading={existing&&<button className="icon-btn danger" aria-label="删除订阅" onClick={()=>confirm(true)}><Trash2 size={19}/></button>}/>}>
    <div className="form-grid">
      {space==='demo'&&!existing&&<div className="destination">
        <label>保存到<Select value={target} onChange={e=>choose(e.target.value as typeof space)}><option value="personal">我的空间</option><option value="demo">示例空间</option></Select></label>
        <p className="hint">{target==='personal'?'保存后进入我的空间，示例数据会单独保留。':'此订阅会保存到示例空间。'}</p>
      </div>}
      <div><div className="form-between"><h3>AI 服务</h3><button className="text-btn" onClick={()=>expand(!more)}>{more?'收起':'更多服务'}<ChevronDown className={more?'up':''} size={15}/></button></div>
        <div className="brand-picker">{(more?providers:Array.from(new Set<Provider>([...providers.slice(0,5),draft.provider,'custom']))).map(id=>
          <button key={id} aria-label={catalog[id].name} title={catalog[id].name} className={draft.provider===id?'selected':''}
            aria-pressed={draft.provider===id} onClick={()=>pickProvider(id)}><Logo provider={id} size={38}/>{draft.provider===id&&<i><Check size={12}/></i>}</button>)}</div>
      </div>
      <div className="pair"><label>订阅名称<input value={draft.name} onChange={e=>set({...draft,name:e.target.value})} maxLength={64} placeholder="AI 服务名称"/></label>
        <label>套餐名称<input placeholder="选填" value={draft.plan} onChange={e=>set({...draft,plan:e.target.value})} maxLength={64}/></label></div>
      <details className="price-fields" open={existing?.price!=null||undefined}>
        <summary>订阅费用 <small>选填</small></summary>
        <div className="trio">
          <NumberBox label="订阅费用" value={draft.price} max={1e8} onChange={price=>set({...draft,price})} placeholder="金额"/>
          <Select aria-label="币种" value={draft.currency} onChange={e=>set({...draft,currency:e.target.value as Subscription['currency']})}>{currencies.map(c=><option key={c}>{c}</option>)}</Select>
          <Select aria-label="计费周期" value={draft.billing} onChange={e=>set({...draft,billing:e.target.value as Subscription['billing']})}><option value="month">每月</option><option value="year">每年</option></Select>
        </div>
      </details>
      <div><div className="form-between"><h3>额度与重置</h3>
        {draft.quotas.length<12&&<button className="text-btn" onClick={()=>set({...draft,quotas:[...draft.quotas,makeQuota('week',Date.now(),'新增额度')]})}><Plus size={16}/>添加额度</button>}
      </div>
      <p className="hint">按平台显示的用量填写，时间使用本机时区。</p></div>
      {draft.quotas.map((q,index)=><QuotaFields key={q.id} q={q} set={edit} index={index} remove={draft.quotas.length>1?()=>set({...draft,quotas:draft.quotas.filter(w=>w.id!==q.id)}):undefined}/>)}
    </div>
  </Sheet>
}

function SubName({sub}:{sub:Subscription}){
  return <div className="sub-name"><Logo provider={sub.provider} size={46}/><div><h2>{sub.name}</h2><small>{[sub.plan,sub.price!==null?sub.currency+' '+sub.price+' / '+(sub.billing==='year'?'年':'月'):''].filter(Boolean).join(' · ')||'自定义订阅'}</small></div></div>
}

export function SubscriptionDetail({sub}:{sub:Subscription}){
  const {data,open,go,save,now}=useApp()
  const [resetId,setReset]=useState<string>()
  const reset=sub.quotas.find(q=>q.id===resetId)
  const [restart,setRestart]=useState(false)
  const [showAll,expand]=useState(false)
  const sessions=data.sessions.filter(s=>s.subId===sub.id)
  const log=data.changes.filter(c=>c.subId===sub.id)
  const toggle=()=>save(replaceSubscription(data,{...sub,paused:!sub.paused}),sub.paused?'已恢复跟踪':'已暂停跟踪')
  const url=catalog[sub.provider].url
  if(reset)return <Confirm title={'重置「'+reset.title+'」？'} danger={false} yes="确认重置" cancel={()=>setReset(undefined)}
    onConfirm={()=>save(resetWindow(data,sub.id,reset.id,Date.now(),restart),'额度已重置')}>
    <p>当前已用 {unitText(actual(reset,data.sessions),reset.unit)} 将归零，重置计数增加 1。只更新 QuotaFlow 中的记录。</p>
    {reset.period==='hours'&&<label className="check-line"><input type="checkbox" checked={restart} onChange={e=>setRestart(e.target.checked)}/>从现在重新计时 {reset.hours} 小时</label>}
    {reset.next!==null&&!restart&&<p>下次自动重置时间仍为 {dateStamp(reset.next)}。</p>}
  </Confirm>
  return <Sheet title="订阅详情" foot={<div className="btn-row">
    <button className="btn secondary" onClick={toggle}>{sub.paused?<Play size={16}/>:<Pause size={16}/>}{sub.paused?'恢复跟踪':'暂停'}</button>
    {!sub.paused&&<><button className="btn secondary" onClick={()=>open({type:'session',subId:sub.id})}>记录会话</button>
      <button className="btn primary" onClick={()=>open({type:'editUsage',id:sub.id})}>更新额度</button></>}
  </div>}>
    <div className="form-grid">
      <div className="form-between"><SubName sub={sub}/><Edit onClick={()=>open({type:'subscription',sub})}/></div>
      {sub.quotas.map(q=>{
        const v=getView(q,sessions)
        const plan=sub.paused?'':pace(v,now)
        return <section className="field-card quota-detail" key={q.id}>
          <div className="form-between"><h3>{q.title}</h3><strong>剩余 {displayPercent(v.remaining)}</strong></div>
          <Bar label={q.title+'已用'} value={v.ratio} color={catalog[sub.provider].color}/>
          <div className="range-meta"><span>已用 {unitText(v.used,q.unit)}</span><span>{q.unit==='%'?'上限 100%':'剩余 '+unitText(v.left,q.unit)+' / '+unitText(q.cap,q.unit)}</span></div>
          <dl className="kv">
            <div><dt>重置周期</dt><dd>{scheduleName(q)}</dd></div>
            <div><dt>下次重置</dt><dd>{q.next===null?'未安排':dateStamp(q.next)+' · '+countdown(q.next,now,true)+'后'}</dd></div>
            <div><dt>累计重置</dt><dd>{q.count} 次</dd></div>
            <div><dt>上次更新</dt><dd>{elapsed(lastUpdate(q,sessions),now)}</dd></div>
          </dl>
          {plan&&<p className="hint plan-line">{plan}</p>}
          {!sub.paused&&<button className="text-btn" onClick={()=>{setReset(q.id);setRestart(false)}}><RotateCcw size={15}/>手动重置</button>}
        </section>
      })}
      {url&&<a href={url} rel="noreferrer" target="_blank" className="text-btn external">打开 {catalog[sub.provider].name} 官方页面</a>}
      <div><div className="form-between"><h3>关联会话 · {sessions.length}</h3>{sessions.length>0&&<button className="view-all" onClick={()=>go('sessions',{subId:sub.id})}>查看全部<ChevronRight size={16}/></button>}</div>
        <SessionList sessions={sessions.slice(0,3)} compact/></div>
      <div><div className="form-between"><h3>额度变更记录</h3>{log.length>5&&<button className="text-btn" onClick={()=>expand(!showAll)}>{showAll?'收起':'展开全部'}</button>}</div>
        <div className="change-log">{log.slice(0,showAll?log.length:5).map(c=>
          <div key={c.id}><div><strong>{c.quotaName} · {({auto:'自动重置',reset:'手动重置',snapshot:'校准',import:'导入'})[c.kind]}{c.count>1?' × '+c.count:''}</strong><small>{dateStamp(c.at)}</small></div>
            <span>{unitText(c.before,c.unit)} → {unitText(c.after,c.unit)}</span></div>)}
        {!log.length&&<p className="hint">尚无重置或校准记录</p>}</div></div>
    </div>
  </Sheet>
}

export function UsageEditor({subId,importMode}:{subId?:string;importMode?:boolean}){
  const {stats,data,save,now}=useApp()
  const active=stats.manual.filter(v=>!v.sub.paused).map(x=>x.sub)
  const initial=active.find(x=>x.id===subId) || active.find(s=>s.id===stats.priority?.sub.id) || active[0]
  const [draft,set]=useState(()=>initial?draftOf(data,initial):null)
  const [show,showImport]=useState(!!importMode)
  const [help,showHelp]=useState(false)
  const [text,write]=useState('')
  const [parsed,setParsed]=useState<string[]>([])
  const [snapshots,remember]=useState<Record<string,{at:number;used:number}>>({})
  const [touched,touch]=useState<string[]>([])
  const [error,fail]=useState('')
  const [msg,info]=useState('')
  if(!draft)return <SubscriptionEditor/>
  const edit=(q:Quota)=>{
    if(snapshots[q.id]&&draft.quotas.find(w=>w.id===q.id)?.used!==q.used){
      const keep={...snapshots}
      delete keep[q.id]
      remember(keep)
    }
    touch(ids=>Array.from(new Set([...ids,q.id])))
    set({...draft,quotas:draft.quotas.map(w=>w.id===q.id?q:w)})
  }
  const submit=async()=>{
    validate(draft)
    if(text.trim()&&!parsed.length)throw new Error('请先解析粘贴的内容，或清空后手动更新')
    const ids=[...touched,...parsed]
    await save(saveSubscription(data,draft,Date.now(),parsed.length?'import':'snapshot',ids.length?ids:draft.quotas.map(q=>q.id),snapshots),'已更新 '+draft.name)
  }
  const parse=(raw:string)=>{
    try{
      const readings=parseReadings(raw)
      const result=applyReadings(draft.quotas,readings,Date.now(),data)
      set({...draft,quotas:result.quotas})
      write('')
      setParsed(result.ids)
      remember(result.snapshots)
      const stamp=readings[0].at
      info('已提取 '+result.ids.length+' 项用量'+(stamp?'（'+dateStamp(stamp)+'）':'')+'。'+(result.skipped?'跳过 '+result.skipped+' 项过期或较旧的用量。':'')+(result.added?'已加上此后记录的会话消耗。':'')+'请核对数值和重置时间。')
      showImport(false)
      fail('')
    }catch(e){fail((e as Error).message)}
  }
  return <Sheet title="更新额度" foot={<SaveFooter onSave={submit} label="保存额度"/>}>
    <div className="form-grid">
      <div className="sub-select"><Logo provider={draft.provider} size={42}/>
        <Select aria-label="选择订阅" value={draft.id} onChange={e=>{
          const next=active.find(x=>x.id===e.target.value)!
          set(draftOf(data,next));write('');setParsed([]);remember({});touch([]);info('');fail('')
        }}>{active.map(s=><option key={s.id} value={s.id}>{s.name}{s.plan?' · '+s.plan:''}</option>)}</Select>
      </div>
      <div className="form-between">
        <button className="text-btn" onClick={()=>showImport(!show)}><ClipboardPaste size={17}/>{show?'收起导入':'粘贴或导入用量'}</button>
        <button className="text-btn muted" aria-expanded={help} onClick={()=>showHelp(!help)}><CircleHelp size={16}/>数据来源</button>
      </div>
      {help&&<div className="note-box">
        <p>以平台用量页或 CLI 状态为准。可粘贴带百分比的状态文本，也可导入 Codex 会话 JSONL 或 Claude Code 状态栏的额度 JSON。</p>
        <p>用量需手动校准或导入。固定周期会按设定时间重置。</p>
        {catalog[draft.provider].url&&<a className="text-btn external" target="_blank" rel="noreferrer" href={catalog[draft.provider].url}>打开 {catalog[draft.provider].name} 官方页面</a>}
      </div>}
      {show&&<div className="form-grid field-card">
        <textarea rows={4} maxLength={120000} aria-label="额度文本" placeholder={'粘贴 /status 输出或额度 JSON，例如\n5h limit: 72% left\nWeekly limit: 38% used'} value={text} onChange={e=>{write(e.target.value);setParsed([]);remember({});fail('')}}/>
        <div className="form-between">
          <label className="file-btn text-btn"><FileUp size={16}/>选择文件<input type="file" accept=".jsonl,.json,.txt" onChange={async e=>{
            const file=e.target.files?.[0]; e.target.value=''
            if(!file)return
            if(file.size>12*1024*1024){fail('文件超过 12 MB，请截取最后一条用量数据。');return}
            try{parse(await file.text())}catch{fail('文件读取失败')}
          }}/></label>
          <button className="btn subtle sm" onClick={()=>parse(text)}>解析用量</button>
        </div>
        <p className="hint">只在当前设备上读取用量字段。请勿粘贴密钥或登录凭证。</p>
        <ErrorLine text={error}/>
      </div>}
      {msg&&<p className="hint green">{msg}</p>}
      {draft.quotas.map(q=><div className="field-card form-grid" key={q.id}>
        <div className="form-between"><h3>{q.title}</h3><small>{scheduleName(q)}</small></div>
        <UsageFields q={q} set={edit}/>
        {q.period!=='manual'&&<label>下次重置时间<DateBox label={q.title+'重置时间'} min={now} value={q.next} change={next=>edit(setNext(q,next))}/></label>}
      </div>)}
      <p className="hint">填写平台当前的累计用量。已包含的历史会话不会重复扣减。</p>
    </div>
  </Sheet>
}
