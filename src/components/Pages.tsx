import {useState} from 'react'
import {DateTime} from 'luxon'
import {CheckCircle2, FolderKanban, MessageSquareText, MoreHorizontal, Pencil, Pin, List, Clock3} from 'lucide-react'
import { useApp } from '../context'
import {shortDate,timeSpent} from '../core/quota'
import {Bar, Empty, Menu, ProjectMark, SearchField, Select} from './kit'
import {QuotaTable,SessionList} from './Lists'
import {fees} from '../core/report'
import {LiveCards} from './Live'
import {GitStrip,GitRows} from './GitHub'
import {privateSync} from '../core/storage'

function Tabs({items,current,set}:{items:[string,string][];current:string;set:(s:string)=>void}){
  return <div className="tabs">{items.map(([id,label])=><button key={id} aria-pressed={id===current} className={id===current?'active':''} onClick={()=>set(id)}>{label}</button>)}</div>
}

export function Subscriptions(){
  const {stats,open}=useApp()
  const [filter,setFilter]=useState('all')
  const [query,setQuery]=useState('')
  const linked=stats.linked.filter(l=>filter!=='paused'&&(l.sub.name+(l.provider==='gemini'?' Antigravity ':' ')+' '+l.sub.plan+' '+l.provider).toLowerCase().includes(query.toLowerCase().trim()))
  const items=stats.manual.filter(v=>(filter==='all'||(filter==='active'&&!v.sub.paused)||(filter==='paused'&&v.sub.paused))&&
    (v.sub.name+' '+v.sub.plan).toLowerCase().includes(query.toLowerCase().trim()))
  const prices=fees(stats.plans)
  return <>
    <div className={'page-controls'+(!stats.manual.length?' only-live':'')}>{stats.manual.length>0&&<Tabs items={[[ 'all','全部'],['active','使用中'],['paused','已暂停']]} current={filter} set={setFilter}/>}
      <SearchField value={query} onChange={setQuery} placeholder="搜索订阅或套餐"/></div>
    <LiveCards links={linked}/>
    {(!linked.length||items.length>0)&&<QuotaTable items={items} full/>}
    <section className="card cost-summary">
    <div className="statline">
      <div><small>使用中</small><strong>{stats.plans.length} <i>个订阅</i></strong></div>
      <div><small>{stats.unknownCount?'待更新':'可用订阅'}</small><strong>{stats.unknownCount||stats.availableCount} <i>个</i></strong></div>
      <div><small>累计重置</small><strong>{stats.totalResets} <i>次</i></strong></div>
      <div><small>折合月费 · 已填价格</small><strong className="amount">{prices||'未填写'}</strong></div>
    </div>
      <button className="report-link" onClick={()=>open({type:'report'})}>用量报告与费用明细<span>7 天 / 30 天</span></button>
    </section>
  </>
}

export function Projects(){
  const {data,open,go,now,github,projectLinks,space}=useApp()
  const [filter,setFilter]=useState('all')
  const [query,setQuery]=useState('')
  const connected=privateSync&&space==='personal'
  const list=data.projects.filter(p=>{
    const link=projectLinks.get(p.id)
    const bucket=link?.value===null?'pending':p.progress===100?'done':'open'
    return (filter==='all'||bucket===filter)&&[p.name,p.description,link?.item.name,data.projectNotes?.[p.id]?.next,(link?.item.recent??link?.item.details)?.subject].join(' ').toLowerCase().includes(query.toLowerCase().trim())
  })
  const repos=list.flatMap(p=>projectLinks.get(p.id)??[])
  const local=list.filter(p=>!projectLinks.has(p.id))
  const tabs:[string,string][]=[['all','全部'],['open','进行中'],['done','已完成']]
  if(projectLinks.size||filter==='pending')tabs.splice(2,0,['pending','待评估'])
  return <>
    {connected&&<GitStrip/>}
    <div className="page-controls">
      <Tabs items={tabs} current={filter} set={setFilter}/>
      <SearchField value={query} onChange={setQuery} placeholder="搜索项目"/>
    </div>
    {repos.length>0&&<GitRows items={repos}/>}
    {local.length?<div className="project-grid">{local.map(p=>{
      const sessions=data.sessions.filter(s=>p.id===s.projectId)
      const minutes=sessions.reduce((n,s)=>n+s.minutes,0)
      return <div className={'card project-tile tone-'+p.color} key={p.id}>
        <button className="project-open" onClick={()=>open({type:'projectView',id:p.id})}>
          <ProjectMark item={p} size={46}/>
          <h2>{data.projectNotes?.[p.id]?.pinned&&<Pin size={14} aria-label="已置顶"/>}{p.name}</h2>
          <p>{data.projectNotes?.[p.id]?.next?'下一步 · '+data.projectNotes[p.id].next:p.description||'尚未填写项目简介'}</p>
          <div className="tile-progress"><span>{p.progress===100?<><CheckCircle2 size={16}/>已完成</>:'项目进度'}</span><strong>{p.progress}%</strong></div>
          <Bar label={p.name+'的进度'} value={p.progress}/>
          <div className="project-meta"><span><MessageSquareText size={16}/>{sessions.length} 次</span>
            <span><Clock3 size={16}/>{timeSpent(minutes)}</span>
            <small>{shortDate(Math.max(p.updatedAt,sessions[0]?.at||0),now)}</small>
          </div>
        </button>
        <Menu className="tile-menu" title={p.name+' 操作'} trigger={<span className="icon-btn"><MoreHorizontal size={21}/></span>}
          items={[{id:'edit',name:'编辑项目',icon:Pencil},{id:'history',name:'查看会话',icon:List}]}
          onChange={id=>id==='history'?go('sessions',{projectId:p.id}):open({type:'project',project:p})}/>
      </div>
    })}</div>:repos.length||github.pending?null:<div className="card"><Empty icon={FolderKanban} title={query||filter!=='all'?'没有符合条件的项目':'新建第一个项目'} description="一个项目可以关联多个 AI 订阅和多次会话。" action={()=>open({type:'project'})} label="新建项目"/></div>}
  </>
}

export function Sessions(){
  const {route,go,data,open,stats,now,live,space}=useApp()
  const info=space==='personal'?live.feed?.insights:null
  const [sub,setSub]=useState(route.subId||'')
  const [project,setProject]=useState(route.projectId||'')
  const [query,setQuery]=useState('')
  const [days,setDays]=useState('all')
  const [limit,more]=useState(30)
  const start=days==='all'?0:DateTime.fromMillis(now).startOf('day').minus({days:+days-1}).toMillis()
  const list=data.sessions.filter(s=>s.at>=start&&(!sub||s.subId===sub)&&(!project||s.projectId===project)&&
    [s.title,s.note,s.subName,s.projectName].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  const label=list.reduce((n,s)=>n+s.minutes,0)
  const filtered=query||days!=='all'||sub||project
  const subLabels=new Map<string,string>(),projectLabels=new Map<string,string>()
  for(const s of data.sessions){
    subLabels.set(s.subId,s.subName)
    if(s.projectId)projectLabels.set(s.projectId,s.projectName)
  }
  for(const s of data.subs)subLabels.set(s.id,s.name)
  for(const p of data.projects)projectLabels.set(p.id,p.name)
  const clear=()=>{setSub('');setProject('');setDays('all');setQuery('');more(30);go('sessions')}
  return <>
    <div className="page-controls log-controls">
      <SearchField value={query} onChange={setQuery} placeholder="搜索会话标题或笔记"/>
      <div className="log-filters">
        <Select value={sub} onChange={e=>setSub(e.target.value)} aria-label="筛选订阅">
          <option value="">全部订阅</option>
          {Array.from(subLabels).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </Select>
        <Select value={project} onChange={e=>setProject(e.target.value)} aria-label="筛选项目">
          <option value="">全部项目</option>
          {Array.from(projectLabels).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </Select>
        <Select value={days} onChange={e=>setDays(e.target.value)} aria-label="筛选日期">
          <option value="all">全部时间</option><option value="1">今天</option><option value="7">近 7 天</option><option value="30">近 30 天</option>
        </Select>
      </div>
    </div>
    {info?.assistant===2&&<button className="auto-session" onClick={()=>open({type:'live'})}>
      {info.auto?<>自动记录 · {info.codex.activityError||info.gemini.activityError?'部分读取失败':info.codex.activityAt||info.gemini.activityAt?'最近更新于 '+shortDate(Math.max(info.codex.activityAt,info.gemini.activityAt),now):'等待检测'}</>:'自动记录已关闭 · 可在 Windows 托盘开启'}</button>}
    <section className="card session-card">
      <div className="card-title"><h2>{list.length} 次会话 {label>0&&<small>已记录 {timeSpent(label)}</small>}</h2>
        {filtered&&<button className="text-btn" onClick={clear}>清除筛选</button>}</div>
      {list.length?<SessionList sessions={list.slice(0,limit)}/>:<Empty title={filtered?'未找到符合条件的会话':'还没有会话'} icon={MessageSquareText}
        action={!filtered?()=>open({type:stats.plans.length?'session':'subscription'}):undefined} label={stats.plans.length?'记录会话':'添加订阅'}/>}
      {list.length>limit&&<button className="load-more" onClick={()=>more(limit+30)}>加载更多</button>}
    </section>
  </>
}
