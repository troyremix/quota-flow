import {useState} from 'react'
import {CalendarClock, CreditCard, FolderKanban, MessageSquareText, Pencil, Pin, Plus, RefreshCw} from 'lucide-react'
import {isAutomatic} from '../core/projection'
import {catalog} from '../core/catalog'
import {countdown, HOUR, shortDate, timeSpent, type View} from '../core/quota'
import {displayPercent,digit, type Project,type Session} from '../core/schema'
import {useApp} from '../context'
import {GitMark} from './GitMark'
import {ModelsRow} from './Models'
import {Bar,Empty,Logo,Menu,ProjectMark} from './kit'

const sorts=[{id:'time',name:'按重置时间'},{id:'left',name:'按剩余额度'},{id:'used',name:'按使用比例'},{id:'default',name:'按添加顺序'}]

export function QuotaTable({items,full=false}:{items:View[];full?:boolean}){
  const app=useApp()
  const [sort,setSort]=useState('time')
  const sorted=[...items].sort((a,b)=>{
    if(a.sub.paused!==b.sub.paused)return a.sub.paused?1:-1
    switch(sort){
      case 'left':return b.remaining-a.remaining
      case 'used':return a.remaining-b.remaining
      case 'time':return (a.nearest.q.next??Infinity)-(b.nearest.q.next??Infinity)
      default:return 0
    }
  })
  return <section className={'card quota-table'+(full?' full':'')}>
    <div className="card-title">
      <h2>{full?'订阅列表':'我的订阅'}<small className="counter">{items.length}</small></h2>
      <div className="title-tools">
        {items.length>1&&<Menu title="订阅排序" value={sort} onChange={setSort} items={sorts} sort/>}
        {!full&&<button className="add-link" onClick={()=>app.open({type:'subscription'})} aria-label="添加订阅" title="添加订阅"><Plus size={18} strokeWidth={2.2}/><span>添加订阅</span></button>}
      </div>
    </div>
    {items.length>0?<div className="sub-rows">
      <div className="sub-grid column-labels">
        <span>订阅 / 套餐</span><span>已用额度</span><span>距离重置</span><span>重置次数</span>
        {full&&<span>订阅费用</span>}<span/>
      </div>
      {sorted.map(v=><SubRow key={v.sub.id} view={v} full={full}/>)}
    </div>:app.data.subs.length && full?<Empty title="没有符合条件的订阅" icon={CreditCard}/>:<Empty icon={CreditCard} title="添加第一个 AI 订阅" description="从常用服务中选择，或自定义额度和重置周期。" label="添加订阅" action={()=>app.open({type:'subscription'})}/>}
  </section>
}

function SubRow({view,full}:{view:View;full:boolean}){
  const {open,now,space}=useApp()
  const {sub,primary:v,nearest:n,count}=view
  const q=n.q
  const split=q.id!==v.q.id && !sub.paused && q.next!==null
  const next=q.next
  const timed=next!==null
  const soon=timed && next-now<=HOUR
  const percentage=displayPercent(v.ratio)
  const balance=v.q.unit==='%'?displayPercent(v.remaining):digit(v.left)+(full?' / '+digit(v.q.cap):'')+' '+v.q.unit
  const title=sub.paused?'已暂停':timed?countdown(next,now):q.period==='once'?'待设置':'手动重置'
  const logoColor=catalog[sub.provider].color
  const more=(id:string)=>{
    if(id==='quota')open({type:'editUsage',id:sub.id})
    if(id==='edit')open({type:'subscription',sub})
    if(id==='session')open({type:'session',subId:sub.id})
    if(id==='time')open({type:'detail',id:sub.id})
  }
  return <div className={'sub-row'+(sub.paused?' paused':'')}>
    <button className="sub-grid sub-body" onClick={()=>open({type:'detail',id:sub.id})} aria-label={sub.name+' 详情，'+(split?v.q.title:'')+'已用 '+percentage+'，'+(split?q.title:'')+title}>
      <span className="sub-info">
        <Logo provider={sub.provider}/>
        <span><strong>{sub.name}</strong><small>{sub.plan||v.q.title}</small></span>
      </span>
      <span className="meter">
        <span className="meter-inner">
          <Bar value={v.ratio} color={logoColor} label={sub.name+' 已用'}/>
          <b className={v.ratio>=90?'red':''}><i>已用 </i>{percentage}</b>
        </span>
        {full?<small>剩余 {balance} · {v.q.title}</small>
          :(split||v.q.unit!=='%')&&<small>{split?v.q.title+' · ':''}剩余 {balance}</small>}
      </span>
      <span className={'countdown'+(soon&&!sub.paused?' soon':'')}>
        <b>{title}<i>{timed&&!sub.paused?'后重置':''}</i></b>
        <small>{split?q.title:!sub.paused&&timed?shortDate(next,now):!sub.paused?q.title:'暂停跟踪'}</small>
      </span>
      <span className="reset-count">{count}<small> 次</small></span>
      {full&&<span className="price">{sub.price===null?'未设置':<>{sub.currency==='USD'?'$':sub.currency==='CNY'?'¥':sub.currency+' '}{digit(sub.price)}<small> / {sub.billing==='month'?'月':'年'}</small></>}</span>}
    </button>
    <Menu trigger={<span className="icon-btn more" title="更多操作"><span aria-hidden>•••</span></span>} items={[
      ...(!sub.paused?[{id:'quota',name:'更新额度',icon:RefreshCw},{id:'session',name:'记录会话',icon:MessageSquareText}]:[]),
      {id:'edit',name:'编辑订阅',icon:Pencil},{id:'time',name:'详情与重置',icon:CalendarClock},
    ]} title={sub.name+' 更多操作'} onChange={more}/>
    {!full&&space==='demo'&&!sub.paused&&(sub.provider==='codex'||sub.provider==='gemini')&&
      <ModelsRow preview provider={sub.provider}/>}
  </div>
}

export function ProjectList({projects}:{projects:Project[]}){
  const {open,projectLinks,now,data}=useApp()
  return projects.length?<div className="project-list">
    {projects.map(p=><button className={'project-line tone-'+p.color} key={p.id} onClick={()=>open({type:'projectView',id:p.id})}>
      {projectLinks.has(p.id)?<GitMark/>:<ProjectMark item={p}/>}<span className="project-data"><span><strong>{data.projectNotes?.[p.id]?.pinned&&<Pin size={13} aria-label="已置顶"/>}{p.name}</strong>
        <b>{projectLinks.get(p.id)?.value===null?'待评估':p.progress+'%'}</b></span>
        {data.projectNotes?.[p.id]?.next?<small>下一步 · {data.projectNotes[p.id].next}</small>:
          projectLinks.get(p.id)?.value===null?<small>{(projectLinks.get(p.id)?.item.recent??projectLinks.get(p.id)?.item.details)?.subject||'最近活动 · '+shortDate(p.updatedAt,now)}</small>:<Bar value={p.progress} label={p.name+' 进度'}/>}
      </span></button>)}
  </div>:<Empty compact title="暂无进行中的项目" icon={FolderKanban} label="新建项目" action={()=>open({type:'project'})}/>
}

export function SessionList({sessions,compact=false}:{sessions:Session[];compact?:boolean}){
  const {data,open,now}=useApp()
  return sessions.length?<div className={'session-list'+(compact?' compact':'')}>
    {sessions.map(s=>{
      const sub=data.subs.find(x=>x.id===s.subId)
      const project=data.projects.find(x=>x.id===s.projectId)
      const assigned=project?.name||s.projectName
      const date=shortDate(s.at,now)
      return <button className="session-line" key={s.id} onClick={()=>open({type:'sessionView',id:s.id})}>
        <Logo provider={sub?.provider||s.provider} size={compact?36:42}/>
        <span className="session-title"><strong>{s.title}</strong><small>{sub?.name||s.subName}{isAutomatic(s)?' · 自动':''}{assigned?' · '+assigned:''}</small></span>
        {!compact&&<span className="session-values">{s.amounts.filter(v=>v.amount>0).map(a=>digit(a.amount)+a.unit).join(' / ')}</span>}
        <span className="session-time">{date}{!compact&&<small>{s.minutes?timeSpent(s.minutes):'未记时长'}</small>}</span>
      </button>
    })}
  </div>:<Empty compact icon={MessageSquareText} title="暂无会话记录"/>
}
