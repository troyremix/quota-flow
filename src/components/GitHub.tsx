import {useState} from 'react'
import {ArrowUpRight,ChevronRight,GitCommitHorizontal,GitFork,Pin,LockKeyhole,RefreshCw,ShieldCheck} from 'lucide-react'
import {useApp} from '../context'
import {gitPage,isIncluded,measurement,setGitChoice,type GitPreferences,type ProjectLink} from '../core/github'
import {elapsed,shortDate} from '../core/quota'
import {GitMark} from './GitMark'
import {Bar,Confirm,ErrorLine,SaveFooter,Select,Sheet} from './kit'
import {ProgressField} from './Inputs'

function useGitStatus(){
  const {github:{enabled,pending,message,error,result},now}=useApp()
  if(!enabled)return '已暂停'
  if(error)return error
  if(pending)return '正在检查更新…'
  if(message)return message
  if(result?.warning==='rate'&&result.catalog?.feed?.read)return '已检查提交 · '+shortDate(result.catalog.feed.at,now).slice(-5)
  if(result?.warning==='rate')return (result.catalog?'上次读取 ':'请求受限 · ')+shortDate(result.catalog?.at??result.retryAt,now).slice(-5)+(result.catalog?'':' 后重试')
  if(result?.warning==='busy')return '云端正在读取…'
  if(result?.warning==='partial')return '部分项目待更新'
  if(result?.warning==='offline')return result.catalog?'更新失败，显示上次数据':'暂未获取项目'
  if(result?.warning==='install')return '请检查 GitHub 授权'
  return result?.catalog?elapsed(result.catalog.at,now)+'更新':'未连接'
}

export function GitStrip(){
  const {github,open,projectLinks}=useApp()
  const status=useGitStatus()
  if(github.result?.state==='unconfigured')return null
  return <div className="card git-strip">
    <button className="git-source" aria-label="GitHub 同步设置" onClick={()=>open({type:'github'})}>
      <GitMark size={38}/>
      <span><strong>GitHub</strong><small role="status">{github.result?.catalog?projectLinks.size+' 个项目 · ':''}{status}</small></span>
      <ChevronRight size={16}/>
    </button>
    {github.enabled?<button className="icon-btn" title="刷新 GitHub" aria-label="刷新 GitHub" onClick={()=>github.refresh(true)}
      disabled={github.pending}><RefreshCw size={18} className={github.pending?'rotating':''}/></button>:
      <button className="text-btn" onClick={()=>open({type:'github'})}>管理</button>}
  </div>
}

export function GitRows({items}:{items:ProjectLink[]}){
  const {open,data,now}=useApp()
  const sessions=new Map<string,number>()
  for(const s of data.sessions)if(s.projectId)sessions.set(s.projectId,(sessions.get(s.projectId)??0)+1)
  return <div className="card git-rows">
    <div className="git-head" aria-hidden><span>项目</span><span>最近活动</span><span>已完成 Issues</span><span>开放 PR</span><span>进度</span><i/></div>
    {items.map(({project:p,item,value,choice,tasks})=>{
      const activity=item.recent?.commitAt||item.details?.commitAt||item.pushedAt||item.updatedAt
      const commits=item.details?.commits
      const count=sessions.get(p.id)
      const focus=data.projectNotes?.[p.id]
      const subject=(item.recent??item.details)?.subject
      return <div className="git-row" key={p.id}>
        <button className="git-open" onClick={()=>open({type:'projectView',id:p.id})}>
          <span className="git-name">{focus?.pinned&&<Pin size={13} aria-label="已置顶"/>}<strong>{p.name}</strong>
            {item.private&&<LockKeyhole size={14} aria-label="私有"/>}
            {item.fork&&<GitFork size={14} aria-label="Fork"/>}
            {item.archived&&<small>已归档</small>}
          </span>
          <small>{item.board?'项目看板':item.recent?item.recent.after?'新提交 '+item.recent.after+' 次':'有新提交':commits!=null?commits+' 次提交':'代码仓库'}{count?' · '+count+' 次会话':''}
            <span className="git-when"> · {shortDate(activity,now)}</span>{item.incomplete?' · 待更新':''}</small>
          {(focus?.next||subject)&&<small className="git-subject">{focus?.next?'下一步 · '+focus.next:subject}</small>}
        </button>
        <span className="git-cell">{shortDate(activity,now)}</span>
        <span className="git-cell">{item.board||!item.details?.issues?.total?'—':item.details.issues.done+' / '+item.details.issues.total}</span>
        <span className="git-cell">{item.details?.pulls?.open??'—'}</span>
        <button aria-label={p.name+' 修正进度'} className={'git-value'+(value===null?' unset':'')} onClick={()=>open({type:'githubEdit',id:p.id})}>
          {value===null?<span>待评估</span>:<>
            <span><small>{choice.manual!==undefined?'手动':tasks?<><span className="git-fraction">{tasks.done}/{tasks.total}</span><span className="git-basis">{item.board?'看板':choice.milestone?'里程碑':item.details?.issues?.total?'自动':'清单'}</span></>:''}</small><strong>{value}%</strong></span>
            <Bar label={p.name+' 进度'} value={value} color={value===100?'var(--good)':'var(--blue)'}/>
          </>}
        </button>
        <button className="icon-btn" title="查看详情" aria-label={p.name+' 项目详情'} onClick={()=>open({type:'projectView',id:p.id})}><ChevronRight size={17}/></button>
      </div>
    })}
  </div>
}

function reasons(link:ProjectLink){
  if(link.item.incomplete)return '部分数据暂未更新，完成率以最近可用的任务为准。'
  if(link.choice.milestone&&!link.tasks)return '找不到所选里程碑。可切换为自动或手动进度。'
  if(link.item.board)return '按看板中的已完成任务计算，忽略已归档项。'
  if(link.automatic===null)return '暂无 Issues 或 README 任务清单，可先手动填写进度。'
  return link.label==='README 任务'?'按 README 中勾选的任务计算。':'按已完成任务占比计算，排除 PR、重复和不计划处理的任务。'
}
export function GitDetailsView({link}:{link:ProjectLink}){
  const {github,now,open}=useApp()
  const {item,choice,value,automatic,label,tasks}=link
  const d=item.details
  const latest=item.recent??d
  const path=gitPage(github.result!.catalog!.login,item)
  return <div className="git-details">
    <section className="field-card">
      <div className="tile-progress"><span>{choice.manual!==undefined?'手动进度':'项目进度'}</span><strong>{value===null?'待评估':value+'%'}</strong></div>
      {value!==null&&<Bar value={value} label="项目进度" color="var(--blue)"/>}
      {automatic!==null&&tasks&&<p>{label} · 已完成 {tasks.done} / {tasks.total}{choice.manual!==undefined?'，自动进度 '+automatic+'%':''}</p>}
      <p>{reasons(link)}</p>
    </section>
    <a className="git-link" href={path} target="_blank" rel="noreferrer"><GitMark size={28}/><span>{item.name}{item.private?' · 私有':''}</span><ArrowUpRight size={16}/></a>
    {!item.board&&latest?.subject&&<p className="latest-commit"><small>最近提交</small>{latest.subject}</p>}
    {!item.board&&<dl>
      <div><dt>{item.recent?'上次统计的提交数':'默认分支提交'}</dt><dd>{d?.commits??'—'}</dd></div>
      {item.recent?.after&&<div><dt>之后的新提交</dt><dd>{item.recent.after} 次</dd></div>}
      {latest?.sha&&<div><dt>最近提交</dt><dd><a target="_blank" rel="noreferrer" href={path+'/commit/'+latest.sha}>
        <GitCommitHorizontal size={15}/>{latest.sha.slice(0,7)}{latest.commitAt?' · '+shortDate(latest.commitAt,now):''}</a></dd></div>}
      <div><dt>Issues</dt><dd>{!d?.issues?'待更新':d.issues.total?d.issues.done+' / '+d.issues.total+' 已完成':'暂无任务'}</dd></div>
      <div><dt>Pull Requests</dt><dd>{!d?.pulls?'待更新':d.pulls.total?d.pulls.open+' 开放 · '+d.pulls.merged+' 已合并':'暂无 PR'}</dd></div>
      {d?.milestones.map(m=><div key={m.number}><dt>{m.title}</dt><dd>{m.counts.done} / {m.counts.total}{m.due?' · '+shortDate(m.due,now).split(' ')[0]+' 到期':''}</dd></div>)}
    </dl>}
    {github.result?.warning==='rate'&&item.sampledAt>0&&<p className="hint">任务和 PR 统计截至 {shortDate(item.sampledAt,now)}。{item.recent?'最新提交来自 GitHub 公开订阅。':''}</p>}
    {link.source&&<button className="text-btn" onClick={()=>open({type:'project',project:link.source})}>编辑已关联的项目<ChevronRight size={16}/></button>}
  </div>
}

export function GitEditor({link}:{link:ProjectLink}){
  const {save,base}=useApp()
  const {choice,item,project}=link
  const [manual,setManual]=useState(choice.manual!==undefined)
  const [progress,setProgress]=useState(link.value??0)
  const [milestone,selectMilestone]=useState(choice.milestone)
  const [local,selectLocal]=useState(link.source?.id??'')
  const [hide,ask]=useState(false)
  const metric=measurement(item,{milestone})
  const busy=new Set(Object.entries(base.github?.choices??{}).filter(([k])=>k!==item.id).map(([,v])=>v.localId))
  const candidates=base.projects.filter(p=>!busy.has(p.id))
  const apply=()=>{
    const edited=setGitChoice(base,item.id,{manual:manual?progress:undefined,localId:local||undefined,milestone,editedAt:Date.now()})
    const to=candidates.find(p=>p.id===local)
    if(to)edited.sessions=edited.sessions.map(s=>s.projectId===item.id?{...s,projectId:to.id,projectName:to.name}:s)
    return save(edited,manual?'已保存手动进度':'已启用自动进度')
  }
  if(hide)return <Confirm title="隐藏这个项目？" cancel={()=>ask(false)} yes="隐藏项目"
    onConfirm={()=>save(setGitChoice(base,item.id,{...choice,hidden:true}),'已隐藏项目')}>
    仅在 QuotaFlow 中隐藏，保留会话和手动进度。可在 GitHub 同步设置中恢复。
  </Confirm>
  return <Sheet title="更新进度" subtitle={project.name} back foot={<SaveFooter label="保存进度" onSave={apply}/>}>
    <div className="form-grid git-edit">
      <div className="tabs">
        <button aria-pressed={!manual} className={manual?'':'active'} onClick={()=>setManual(false)}>自动同步</button>
        <button aria-pressed={manual} className={manual?'active':''} onClick={()=>setManual(true)}>手动修正</button>
      </div>
      {manual?<><ProgressField value={progress} update={setProgress}/>
        <p className="hint">新提交和任务变化会继续同步。手动值会一直保留，不会写回 GitHub。</p>
        <button className="text-btn" onClick={()=>setManual(false)}>恢复自动{metric.automatic!==null?' · '+metric.automatic+'%':''}</button>
      </>:<>
        {!!(item.details?.milestones.length||milestone)&&<label>计算范围<Select value={milestone??''} onChange={e=>selectMilestone(Number(e.target.value)||undefined)}>
          <option value="">全部任务</option>
          {milestone&&!item.details?.milestones.some(m=>m.number===milestone)&&<option value={milestone}>原里程碑 · 暂不可用</option>}
          {item.details?.milestones.map(m=><option key={m.number} value={m.number}>{m.title}</option>)}
        </Select></label>}
        <div className="field-card"><div className="form-between"><strong>{metric.label}</strong>
          <strong>{metric.automatic===null?'待评估':metric.automatic+'%'}</strong></div>
          <p className="hint">{reasons({...link,...metric,choice:{milestone}})}</p></div>
      </>}
      {!!candidates.length&&<label>关联已有项目<Select value={local} onChange={e=>{
        const target=candidates.find(p=>p.id===e.target.value)
        selectLocal(e.target.value)
        if(target&&!manual&&metric.automatic===null){setProgress(target.progress);setManual(true)}
      }}>
        <option value="">独立显示</option>
        {candidates.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}
      </Select></label>}
      {local&&<p className="hint">保留已有项目的名称和原始进度，将仓库会话归入该项目。解除关联后，会话仍归已有项目。</p>}
      <button className="text-btn danger" onClick={()=>ask(true)}>隐藏此项目</button>
    </div>
  </Sheet>
}

function Toggle({label,value,onChange}:{label:string;value:boolean;onChange:(v:boolean)=>void}){
  return <label className="git-toggle"><span>{label}</span><input type="checkbox" role="switch" checked={value} onChange={e=>onChange(e.target.checked)}/></label>
}
export function GitSettings({failed}:{failed?:boolean}){
  const {github,base,save,now,close,notify}=useApp()
  const {result}=github
  const info=result?.catalog
  const items=info?.projects??[]
  const [draft,set]=useState<GitPreferences>(base.github??{})
  const [pending,wait]=useState(false)
  const [forget,ask]=useState(false)
  const [error,fail]=useState(failed?'GitHub 未完成授权，请确认使用仓库所属账号后重试。':'')
  const status=useGitStatus()
  const register=async()=>{
    wait(true);fail('')
    try{await github.register()}catch{fail('无法开始授权，请刷新后重试。');wait(false)}
  }
  if(forget)return <Confirm title="移除私有仓库授权？" cancel={()=>ask(false)} yes="移除连接" onConfirm={async()=>{
    await github.forget()
    close();notify('已清除私有仓库连接')
  }}>将清除云端保存的应用密钥和私有项目缓存，保留会话与手动进度。仍可同步公开仓库。要完全撤销安装，请在 GitHub 中移除这个应用。</Confirm>
  return <Sheet title="GitHub 同步" subtitle={info?'@'+info.login+' · '+status:status}
    foot={<SaveFooter label="保存设置" onSave={()=>save({...base,github:draft},'已保存 GitHub 设置')}/>}>
    <div className="form-grid git-settings">
      <ErrorLine text={error}/>
      <Toggle label="自动同步项目" value={!draft.paused} onChange={v=>set({...draft,paused:!v})}/>
      <p className="hint">私密版打开、回到前台或保持打开时由云端检查仓库，通常每 5 分钟更新一次。无需 Windows 助手。</p>
      {github.enabled&&<div className="field-card">
        <div className="form-between"><strong>{info?items.filter(p=>isIncluded(p,draft)).length+' 个项目':'GitHub'}</strong>
          <button className="text-btn" disabled={github.pending} onClick={()=>github.refresh(true)}><RefreshCw size={16} className={github.pending?'rotating':''}/>立即同步</button></div>
        <p className="hint">{info?'上次读取 · '+shortDate(info.at,now):status}</p>
        {!!info?.feed?.read&&<p className="hint">已检查 {info.feed.read} 个公开仓库的提交 · {shortDate(info.feed.at,now)}</p>}
        {result?.warning==='rate'&&<p className="hint">GitHub 暂时限制项目列表和任务请求，{shortDate(result.retryAt,now)} 后重试。{result.state==='public'&&'授权后使用独立额度。'}</p>}
        {result?.warning==='partial'&&<p className="hint">部分仓库的任务或提交数据暂未读完，会继续同步。</p>}
        {result?.boards==='restricted'&&<p className="hint">当前 GitHub 授权无法读取个人 Projects 看板。仓库仍可同步。</p>}
        {result?.boards==='partial'&&<p className="hint">看板数据不完整，未对部分任务估算进度。</p>}
      </div>}
      {github.enabled&&result?.canInstall&&<section className="git-auth">
        <h3><ShieldCheck size={18}/>{result.state==='connected'?'只读授权已连接':'同步私有仓库'}</h3>
        <p className="hint">{result.state==='connected'?'在 GitHub 中管理允许访问的仓库。只会读取，不会修改代码、任务或 PR。':result.installUrl?'在 GitHub 中选择允许 QuotaFlow 读取的仓库，点 Install 完成安装。':
          '在 GitHub 点 Create GitHub App，选择仓库后点 Install。只读元数据、内容、Issues 和 PR。无需填写密钥。'}</p>
        {result.installUrl?<a className="btn subtle block" href={result.installUrl} rel="noreferrer">{result.state==='connected'?'管理 GitHub 授权':'继续安装 GitHub 应用'}<ArrowUpRight size={16}/></a>:
          <button className="btn primary block" disabled={pending||github.pending} onClick={register}><GitMark size={20}/>{pending?'正在连接…':'在 GitHub 上授权'}</button>}
        {result.installUrl&&<button className="text-btn danger" onClick={()=>ask(true)}>移除连接</button>}
      </section>}
      {!draft.paused&&<>
        <div><Toggle label="显示 Fork 仓库" value={!!draft.forks} onChange={v=>set({...draft,forks:v})}/>
          <Toggle label="显示已归档项目" value={!!draft.archived} onChange={v=>set({...draft,archived:v})}/></div>
        {!!items.length&&<details>
          <summary>管理显示的项目</summary>
          {items.filter(p=>(!p.fork||draft.forks)&&(!p.archived||draft.archived)).map(p=><Toggle key={p.id}
            label={p.name} value={!draft.choices?.[p.id]?.hidden}
            onChange={v=>set({...draft,choices:{...draft.choices,[p.id]:{...draft.choices?.[p.id],hidden:!v}}})}/>)}
        </details>}
      </>}
      <p className="hint">优先按 Issues 计算，没有可用任务时检查 README 的勾选清单。待评估的项目可手动修正。所有更改只保存在 QuotaFlow。</p>
    </div>
  </Sheet>
}
