import {useState} from 'react'
import {Check,ChevronRight,Clock3,FolderKanban, Link2, MessageSquareText, Pin, Plus, Trash2} from 'lucide-react'
import {useApp, type Modal} from '../context'
import {colors,digit,projectIcons,uid,round,safeUrl,unitText,type Project,type Session,type Subscription} from '../core/schema'
import {actual,dateInput,dateStamp,sessionCounts,timeSpent} from '../core/quota'
import {amountsFor,saveProject,saveSession} from '../core/edit'
import {Bar,Confirm,Edit,Logo,projectMarks,ProjectMark,SaveFooter,Select,Sheet} from './kit'
import {DateBox,NumberBox,ProgressField} from './Inputs'
import {SessionList} from './Lists'
import {SubscriptionEditor} from './Subscription'
import {GitDetailsView} from './GitHub'
import {GitMark} from './GitMark'
import {isAutomatic,removeSession} from '../core/projection'
import {setGitChoice,setProjectNote} from '../core/github'

const names=['产品','代码','设计','文档','发布','研究','网站','移动端']
const colorNames=['蓝','紫','橙','绿','粉','青','黄','灰']
export function ProjectEditor({existing}:{existing?:Project}){
  const {base:data,save,space}=useApp()
  const linked=existing&&Object.entries(data.github?.choices??{}).find(([,choice])=>choice.localId===existing.id)
  const [draft,set]=useState<Project>(()=>existing||{id:uid(),name:'',progress:0,description:'',color:'blue',icon:'box',updatedAt:Date.now()})
  const [del,confirm]=useState(false)
  const submit=()=>{
    if(!draft.name.trim()) throw new Error('请填写项目名称')
    return save(saveProject(data,{...draft,name:draft.name.trim(),updatedAt:Date.now()}),existing?'项目已更新':'项目已创建')
  }
  const remove=()=>{
    const next=linked?setGitChoice(data,linked[0],{...linked[1],localId:undefined}):data
    return save({...setProjectNote(next,draft.id,false,""),projects:next.projects.filter(p=>p.id!==draft.id)},'已删除项目')
  }
  if(del)return <Confirm title="删除项目？" cancel={()=>confirm(false)} onConfirm={remove}>
    将移除「{draft.name}」。关联的会话仍保留在会话历史中。{linked&&'GitHub 项目会恢复独立显示。'}
  </Confirm>
  return <Sheet title={existing?'编辑项目':'新建项目'} subtitle={space==='demo'?'示例空间':''}
    foot={<SaveFooter label={existing?'保存修改':'创建项目'} onSave={submit} leading={existing&&<button className="icon-btn danger" aria-label="删除项目" onClick={()=>confirm(true)}><Trash2 size={18}/></button>}/>}>
    <div className={'form-grid tone-'+draft.color}>
      <div className="sub-select"><ProjectMark item={draft} size={46}/><label className="grow"><input aria-label="项目名称" value={draft.name} placeholder="项目名称" maxLength={64}
        onChange={e=>set({...draft,name:e.target.value})}/></label></div>
      <div className="icon-choices">
        {projectIcons.map((id,i)=>{
          const Icon=projectMarks[id]
          return <button key={id} aria-label={names[i]} aria-pressed={id===draft.icon} className={id===draft.icon?'selected':''} onClick={()=>set({...draft,icon:id})}><Icon size={21}/></button>
        })}
      </div>
      <div className="icon-choices colors">
        {colors.map((color,i)=><button aria-label={colorNames[i]+'色'} aria-pressed={color===draft.color} key={color}
          onClick={()=>set({...draft,color})} className={'tone-'+color}><i>{color===draft.color&&<Check size={17}/>}</i></button>)}
      </div>
      <label>项目简介<textarea rows={4} maxLength={2400} value={draft.description} onChange={e=>set({...draft,description:e.target.value})} placeholder="记录目标、进展或下一步计划（选填）"/></label>
      {linked&&<p className="hint">此处保留项目原始进度。关联期间显示 GitHub 进度，可在项目详情里修正。</p>}
      <ProgressField value={draft.progress} update={progress=>set({...draft,progress})}/>
    </div>
  </Sheet>
}

function ProjectNotes({id}:{id:string}){
  const {data,base,save,space}=useApp()
  const current=data.projectNotes?.[id]
  const [next,setNext]=useState(current?.next??'')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const pinned=current?.pinned??false
  const persist=async(pin:boolean,text:string)=>{
    fail('');wait(true)
    try{
      await save(setProjectNote(base,id,pin,text),pin!==pinned?pin?'已置顶项目':'已取消置顶':'下一步已保存',space,true)
    }catch(e){fail(e instanceof Error?e.message:'无法保存')}
    finally{wait(false)}
  }
  return <div className="project-notes">
    <div className="form-between"><label htmlFor="next-action">下一步</label>
      <button className="text-btn" aria-pressed={pinned} disabled={busy} onClick={()=>persist(!pinned,current?.next??'')}>
        <Pin size={16} fill={pinned?'currentColor':'none'}/>{pinned?'已置顶':'置顶项目'}</button></div>
    <div className="next-action"><input id="next-action" maxLength={180} placeholder="写下自己的下一步（选填）" value={next} onChange={e=>setNext(e.target.value)}/>
      {next.trim()!==(current?.next??'')&&<button disabled={busy} className="btn subtle sm" onClick={()=>persist(pinned,next)}>保存</button>}</div>
    {error&&<p role="alert" className="hint">{error}</p>}
  </div>
}

export function ProjectView({project:p}:{project:Project}){
  const {data,go,open,stats,projectLinks}=useApp()
  const git=projectLinks.get(p.id)
  const edit=()=>git?open({type:'githubEdit',id:p.id}):open({type:'project',project:p})
  const sessions=data.sessions.filter(s=>s.projectId===p.id)
  const agents=Array.from(new Set(sessions.map(s=>data.subs.find(x=>x.id===s.subId)?.name||s.subName)))
  const minutes=sessions.reduce((n,s)=>n+s.minutes,0)
  return <Sheet title="项目详情" foot={<div className="btn-row">
    <button className="btn secondary" onClick={edit}>更新进度</button>
    <button className="btn primary" onClick={()=>stats.plans.length?open({type:'session',projectId:p.id}):open({type:'subscription'})}><Plus size={18}/>{stats.plans.length?'记录会话':'添加订阅'}</button>
  </div>}>
    <div className={'form-grid tone-'+p.color}>
      <div className="form-between"><div className="sub-name">{git?<GitMark size={46}/>:<ProjectMark item={p} size={46}/>}<div><h2>{p.name}</h2><small>更新于 {dateStamp(p.updatedAt)}</small></div></div>
        <Edit onClick={edit}/></div>
      <ProjectNotes id={p.id}/>
      {p.description&&<p className="long-text">{p.description}</p>}
      {git&&<GitDetailsView link={git}/>}
      {(!git||sessions.length>0)&&<div className="field-card">
        {git?<h3>AI 会话</h3>:<><div className="tile-progress"><span>{p.progress===100?'已完成':'进行中'}</span><strong>{p.progress}%</strong></div>
        <Bar label="项目进度" value={p.progress}/></>}
        <div className="project-meta"><span><MessageSquareText size={16}/>{sessions.length} 次会话</span><span><Clock3 size={16}/>{timeSpent(minutes)}</span></div></div>}
      {agents.length>0&&<p className="hint">使用过的订阅 · {agents.join('、')}</p>}
      <div>
        <div className="form-between"><h3>最近会话</h3>{sessions.length>0&&<button className="view-all" onClick={()=>go('sessions',{projectId:p.id})}>查看全部<ChevronRight size={16}/></button>}</div>
        <SessionList sessions={sessions.slice(0,5)} compact/>
      </div>
    </div>
  </Sheet>
}

export function SessionEditor({preset}:{preset:Extract<Modal,{type:'session'}>}){
  const {data,save,space,links,projectLinks,live}=useApp()
  const old=preset.session
  const plans=data.subs.filter(s=>!s.paused || s.id===old?.subId)
  const fallback=plans[0]
  const [id,choose]=useState(old?.subId||plans.find(s=>s.id===preset.subId)?.id||fallback?.id||'')
  const [projectId,assign]=useState(old?.projectId||preset.projectId||'')
  const [title,name]=useState(old?.title||'')
  const [at,time]=useState<number|null>(old?.at||null)
  const [minutes,duration]=useState<number|null>(old?.minutes||null)
  const [amounts,set]=useState<Record<string,number>>(()=>Object.fromEntries(old?.amounts.filter(a=>plans.find(s=>s.id===old.subId)?.quotas.some(q=>q.id===a.id&&q.unit===a.unit)).map(a=>[a.id,a.amount])||[]))
  const [note,write]=useState(old?.note||'')
  const [link,attach]=useState(old?.link||'')
  const [progress,advance]=useState<number>()
  const [del,confirm]=useState(false)
  const sub:Subscription|undefined=plans.find(s=>s.id===id)
  const project=data.projects.find(p=>p.id===projectId)
  const other=data.sessions.filter(s=>s.id!==old?.id)
  const automatic=!!old&&isAutomatic(old)
  const now=Date.now()+(automatic?live.offset:0)
  const eventTime=at===null?now:dateInput(at)===dateInput(now)&&!old?now:at
  if(!sub && !old)return <SubscriptionEditor/>
  const submit=()=>{
    if(!title.trim())throw new Error('请填写会话标题')
    if(!safeUrl.safeParse(link).success)throw new Error('请填写以 https:// 或 http:// 开头的会话链接')
    if(eventTime>now+1000&&!(automatic&&eventTime===old.at))throw new Error('会话时间不能晚于现在')
    const session:Session={
      id:old?.id||uid(),subId:id,subName:sub?.name||old!.subName,provider:sub?.provider||old!.provider,
      projectId:projectId||null,projectName:project?.name||(projectId?old?.projectName||'':''),
      title:title.trim(),note:note.trim(),link:link.trim(),minutes:minutes||0,at:at===null?Date.now():eventTime,
      amounts:links.has(id)?old?.subId===id?old.amounts:[]:sub?amountsFor(sub,amounts,old):old!.amounts,
    }
    const git=projectLinks.get(projectId)
    const updated=saveSession(data,session,git?undefined:progress)
    return save(git&&progress!==undefined?setGitChoice(updated,git.item.id,{...git.choice,manual:progress,editedAt:Date.now()}):updated,old?'会话已更新':'会话已记录')
  }
  if(del)return <Confirm title="删除会话？" cancel={()=>confirm(false)}
    onConfirm={()=>save(removeSession(data,old!),'会话已删除')}>
    {old&&isAutomatic(old)?'这条记录不会再从同一台助手导入。官方客户端中的会话不受影响。':'如果本次消耗仍计入当前周期，会自动退回相应额度。已校准的用量和项目进度保持不变。'}
  </Confirm>
  return <Sheet title={old?'编辑会话':'记录会话'} subtitle={space==='demo'?'示例空间':''}
    foot={<SaveFooter label={old?'保存修改':'保存会话'} onSave={submit} leading={old&&<button className="icon-btn danger" aria-label="删除会话" onClick={()=>confirm(true)}><Trash2 size={19}/></button>}/>}>
    <div className="form-grid">
      {old&&isAutomatic(old)&&<p className="hint">自动记录仅包含最后活动时间和匿名编号。保存修改后，这条记录会保存在你的会话历史中。</p>}
      <label>会话标题<input value={title} onChange={e=>name(e.target.value)} placeholder="这次完成了什么？" maxLength={180}/></label>
      <div className="pair">
        <label>使用的订阅<Select disabled={automatic} value={id} onChange={e=>{choose(e.target.value);set({})}}>
          {old&&!plans.find(s=>s.id===old.subId)&&<option value={old.subId}>{old.subName}（已删除）</option>}
          {plans.map(s=><option key={s.id} value={s.id}>{s.name}{s.plan?' · '+s.plan:''}</option>)}
        </Select></label>
        <label>关联项目<Select value={projectId} onChange={e=>{assign(e.target.value);advance(undefined)}}>
          <option value="">无关联项目</option>
          {old?.projectId&&!data.projects.find(p=>p.id===old.projectId)&&<option value={old.projectId}>{old.projectName}（已删除）</option>}
          {data.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </Select></label>
      </div>
      {project&&(projectLinks.has(project.id)&&progress===undefined?
        <button className="text-btn" onClick={()=>advance(project.progress)}>手动修正项目进度</button>:
        <ProgressField value={progress??project.progress} update={advance}/>)}
      {project&&projectLinks.has(project.id)&&progress!==undefined&&<div className="form-between"><small>保存后将使用手动进度</small>
        <button className="text-btn" onClick={()=>advance(undefined)}>本次不修改</button></div>}
      <div className="pair time-inputs">
        {automatic?<div className="source-time"><small>最后活动时间</small><strong>{dateStamp(old.at)}</strong></div>:
          <label>会话时间<DateBox label="会话时间" value={at??now} change={time} max={now}/></label>}
        <label>耗时<NumberBox label="耗时分钟" value={minutes} whole max={10080} unit="分钟" onChange={duration} placeholder="选填"/></label>
      </div>
      {automatic||links.has(id)?<p className="hint">额度由电脑自动读取，记录会话和项目进度不会重复扣减额度。</p>:sub&&<div className="form-grid field-card">
        <div><h3>本次消耗 <small>选填</small></h3><p className="hint">填写这次新增的用量。百分比按百分点扣减，留空则只记会话。</p></div>
        {old?.subId===sub.id&&old.amounts.filter(a=>!amounts[a.id]&&!sub.quotas.some(q=>q.id===a.id&&q.unit===a.unit)).map(a=>
          <p key={a.id} className="hint">保留历史用量 · {a.title} {unitText(a.amount,a.unit)}</p>)}
        {sub.quotas.map(q=>{
          const counted=sessionCounts({at:eventTime} as Session,q)
          const left=round(q.cap-actual(q,other))
          return <div className="amount-row" key={q.id}>
            <div><strong>{q.title}</strong><small>{counted?'最多 '+unitText(left,q.unit):'早于校准或重置，仅作记录'}</small></div>
            <NumberBox label={q.title+'本次消耗'} value={amounts[q.id]||null} max={q.cap} unit={q.unit}
              onChange={v=>set({...amounts,[q.id]:v||0})}/>
          </div>
        })}
      </div>}
      <label>笔记<textarea rows={3} value={note} onChange={e=>write(e.target.value)} placeholder="记录结论或下一步（选填）" maxLength={12000}/></label>
      <label>会话链接<input type="url" value={link} onChange={e=>attach(e.target.value)} maxLength={2000} placeholder="https://（选填）" autoCapitalize="none"/></label>
    </div>
  </Sheet>
}

export function SessionView({session:s}:{session:Session}){
  const {data,open}=useApp()
  const p=data.projects.find(x=>s.projectId===x.id)
  const sub=data.subs.find(x=>x.id===s.subId)
  return <Sheet title="会话详情" foot={<div className="btn-row">
    {s.link&&<a href={s.link} className="btn secondary" target="_blank" rel="noreferrer"><Link2 size={16}/>打开会话</a>}
    <button className="btn primary" onClick={()=>open({type:'session',session:s})}>编辑会话</button>
  </div>}>
    <div className="form-grid">
      <div className="sub-name"><Logo provider={sub?.provider||s.provider} size={46}/><div><h2>{s.title}</h2>
        <small>{sub?.name||s.subName} · {dateStamp(s.at)}{s.minutes?' · '+timeSpent(s.minutes):''}</small></div></div>
      {isAutomatic(s)&&<p className="hint">自动记录 · 时间表示最后活动。未同步标题、对话内容或项目路径。</p>}
      {p?<button className="btn subtle" onClick={()=>open({type:'projectView',id:p.id})}><FolderKanban size={17}/>{p.name}<ChevronRight size={16}/></button>:s.projectName?<p className="hint">原项目 · {s.projectName}</p>:null}
      {!!s.amounts.length&&<dl className="kv field-card">{s.amounts.map(a=><div key={a.id}><dt>{a.title}</dt><dd>{digit(a.amount)} {a.unit}</dd></div>)}</dl>}
      <div><h3>会话笔记</h3><p className="long-text">{s.note||'没有添加笔记'}</p></div>
    </div>
  </Sheet>
}
