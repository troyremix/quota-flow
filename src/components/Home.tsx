import {ChevronRight,ChartNoAxesColumn} from 'lucide-react'
import {useApp} from '../context'
import {countdown, shortDate, startOfDay} from '../core/quota'
import {QuotaTable, ProjectList, SessionList} from './Lists'
import {ActivityCard} from './Chart'
import {LiveCards, Welcome} from './Live'
import {Logo} from './kit'

function Summary(){
  const {stats,open,data,go}=useApp()
  const {availableCount,unknownCount,plans,today}=stats
  return <section className="facts" aria-label="今日概况">
    <div className="hero-stats">
      <button onClick={()=>go('subscriptions')}><span>{unknownCount?unknownCount+' 个待更新':'可用订阅'}</span><strong>{unknownCount===plans.length&&plans.length?'—':availableCount}<small>{unknownCount?' 可用':' / '+plans.length}</small></strong></button>
      <button onClick={()=>open({type:'stats'})}><span>今日重置</span><strong>{today}<small> 次</small></strong></button>
      <button onClick={()=>go('projects')}><span>我的项目</span><strong>{data.projects.length}<small> 个</small></strong></button>
    </div>
    <button className="fact-report" aria-label="用量报告" onClick={()=>open({type:'report'})}><ChartNoAxesColumn size={20}/><span>用量报告</span><ChevronRight size={15}/></button>
  </section>
}

function Schedule(){
  const {stats,open,now,links}=useApp()
  const upcoming=stats.planned.filter(w=>w.next!==null).slice(0,3)
  const days=new Map<number,typeof upcoming>()
  for(const item of upcoming){
    const date=startOfDay(item.next!)
    if(!days.has(date))days.set(date,[])
    days.get(date)!.push(item)
  }
  return <section className="card reset-preview">
    <div className="card-title"><h2>重置日程</h2><button className="view-all" onClick={()=>open({type:'stats'})}>查看全部<ChevronRight size={16}/></button></div>
    <div className="timeline">
      {[...days].map(([day,rows])=><div className="schedule-day" key={day}>
        <span className="schedule-date">{shortDate(day,now).split(' ')[0]}</span>
        <div>{rows.map(w=><button key={w.id} onClick={()=>open({type:'detail',id:w.sub.id})}>
          <time dateTime={new Date(w.next!).toISOString()}>{shortDate(w.next!,now).slice(-5)}</time>
          <Logo provider={links.get(w.sub.id)?.provider==='gemini'?'antigravity':w.sub.provider} size={31}/>
          <span className="schedule-item"><strong>{w.sub.name}</strong><small>{w.name}</small></span>
          <span className="schedule-in">{countdown(w.next,now,true)}后</span>
        </button>)}</div>
      </div>)}
      {!days.size&&<p className="hint">{stats.linked.length?'暂无已确认的重置时间':'尚未设置重置时间'}</p>}
    </div>
  </section>
}

export function Home(){
  const {data,stats,go,firstRun}=useApp()
  if(firstRun)return <Welcome/>
  const projects=data.projects.filter(p=>p.progress<100||data.projectNotes?.[p.id]?.pinned).slice(0,3)
  const active=stats.manual.filter(v=>!v.sub.paused)
  const synced=stats.linked.length>0
  const sessions=data.sessions.length>0
  const scheduled=stats.plans.length>0
  return <div className={'home-grid'+(synced?' has-live':'')}>
    <Summary/>
    {synced&&<LiveCards links={stats.linked}/>}
    <div className={'home-body'+(synced&&!active.length?' automatic':'')}>
      <div className="home-left">
        {(!synced||active.length>0)&&<QuotaTable items={active}/>}
        {synced&&!active.length&&<Schedule/>}
        {sessions&&<section className="card recents">
          <div className="card-title"><h2>最近会话</h2><button className="view-all" onClick={()=>go('sessions')}>查看全部<ChevronRight size={16}/></button></div>
          <SessionList sessions={data.sessions.slice(0,4)} compact/>
        </section>}
      </div>
      <aside className="home-right">
        {scheduled&&(!synced||active.length>0)&&<Schedule/>}
        {projects.length>0&&<section className="card progress-card">
          <div className="card-title"><h2>项目进度</h2><button className="view-all" onClick={()=>go('projects')}>查看全部<ChevronRight size={16}/></button></div>
          <ProjectList projects={projects}/>
        </section>}
        {sessions&&<ActivityCard/>}
      </aside>
    </div>
  </div>
}
