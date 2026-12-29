import {ArrowUpRight, ChevronRight, Info, Sparkles} from 'lucide-react'
import {useApp} from '../context'
import {displayPercent,livePercent} from '../core/schema'
import {countdown, HOUR, shortDate, startOfDay} from '../core/quota'
import {isResetEstimate} from '../core/live'
import {QuotaTable, ProjectList, SessionList} from './Lists'
import {ActivityCard} from './Chart'
import {LiveCards, Welcome} from './Live'
import {Logo} from './kit'

// A stable 100-tick scale keeps the dial legible at phone size. The
// number is the accessible value, so the individual marks are decorative.
const ticks=Array.from({length:100},(_,i)=>({
  angle:-135+270*i/99,
  color:'hsl('+(223-35*i/99)+' 94% '+(58-13*i/99)+'%)',
}))
function Summary(){
  const {stats,open,data,go,projectLinks}=useApp()
  const pending=[...projectLinks.values()].some(p=>p.value===null)
  const {availableCount,plans,average,today}=stats
  const pct=average===null?'—':displayPercent(average).replace('%','')
  return <section className="card summary">
    <button className="dial" onClick={()=>open({type:'average'})} aria-label="平均剩余额度的计算方式" aria-describedby="avg-balance">
      <svg className="scale" viewBox="0 0 220 194" aria-hidden>
        {ticks.map((tick,i)=><line key={i} transform={'rotate('+tick.angle+' 110 110)'}
          x1="110" x2="110" y1="5" y2="21" strokeWidth="2.85" strokeLinecap="round"
          stroke={average!==null&&i<Math.round(average)?tick.color:'var(--track)'}/>)}
      </svg>
      <span id="avg-balance" className={'hero-number'+(pct.length>2?' long':'')}>{pct}{average!==null&&<span>%</span>}</span>
      <span className="average">平均剩余额度 <Info size={14}/></span>
    </button>
    <div className="hero-stats">
      <button onClick={()=>go('subscriptions')}><span>可用订阅</span><strong>{availableCount}<small> / {plans.length}</small></strong></button>
      <button onClick={()=>open({type:'stats'})}><span>今日重置</span><strong>{today}<small> 次</small></strong></button>
      <button onClick={()=>go('projects')}><span>{pending?'我的项目':'进行中项目'}</span><strong>{pending?data.projects.length:data.projects.filter(p=>p.progress<100).length}<small> 个</small></strong></button>
    </div>
  </section>
}

function Advice(){
  const {stats,open,now,links}=useApp()
  const v=stats.priority
  const percent=v&&links.has(v.sub.id)?livePercent:displayPercent
  const quotaName=(name:string)=>name==='每周'?'周额度':name==='每日'?'日额度':name.endsWith('额度')?name:name+'额度'
  const soon=v?.nearest.q.next
  const q=v?.nearest.q
  const multi=v?.primary.q.id!==q?.id
  const old=v&&now-v.updatedAt>24*HOUR
  const unclear=stats.linked.some(l=>!l.main?.valid||l.main.blocked||l.main.windows.some(w=>w.left===null))
  const full=stats.linked.find(l=>l.snapshot&&l.main?.available&&l.main.windows.every(w=>isResetEstimate(w,l.snapshot!.at)))
  const suggestFull=full&&(!soon||soon-now>24*HOUR)&&!old
  const title=suggestFull?'可以先用 '+full.sub.name:
    v?old?'更新用量后再规划':v.constrained?'留意 '+v.sub.name+' 的限制':'优先使用 '+v.sub.name:
      unclear?'等待读取最新额度':stats.plans.length?'暂无可用额度':'开始管理订阅'
  return <button className="card advice" onClick={()=>{
    if(suggestFull)open({type:'detail',id:full.sub.id})
    else if(!v&&unclear)open({type:'live'})
    else if(!stats.plans.length)open({type:'subscription'})
    else if(!v)open({type:'notifications'})
    else if(old)open({type:'editUsage',id:v.sub.id})
    else open({type:'detail',id:v.sub.id})
  }}>
    <span className="advice-head"><Sparkles size={17}/>使用建议<ArrowUpRight size={17}/></span>
    <strong className="advice-lead">{title}</strong>
    <span className="advice-body">
      {suggestFull?<>Gemini 满额{v&&v.sub.id!==full.sub.id&&<>，{v.sub.name} {quotaName(v.primary.q.title)}剩 {percent(v.remaining)}</>}。</>:
        v?old?<>{v.sub.name} 已超过一天未更新。</>:v.constrained?<>{quotaName(v.constrained.q.title)}仅剩 {percent(v.constrained.remaining)}。{q.title}重置后仍受此限制。</>:<>
          {quotaName(q.title)}剩 <span>{percent(v.nearest.remaining)}</span>{soon?<>，<span>{countdown(soon,now,true)}后重置。</span></>:'。'}
          {multi&&<>{quotaName(v.primary.q.title)}剩 {percent(v.remaining)}。</>}
        </>:unclear?'查看同步状态和各组额度。':stats.plans.length?'查看下一次重置时间。':'添加订阅后，这里会显示使用建议。'}
    </span>
  </button>
}

function Schedule(){
  const {stats,open,now}=useApp()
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
          <Logo provider={w.sub.provider} size={31}/>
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
  const projects=data.projects.filter(p=>p.progress<100).slice(0,3)
  const active=stats.manual.filter(v=>!v.sub.paused)
  const synced=stats.linked.length>0
  const sessions=data.sessions.length>0
  const scheduled=stats.plans.length>0
  return <div className={'home-grid'+(synced?' has-live':'')}>
    <div className="overview">
      <Summary/>
      {synced?<LiveCards links={stats.linked}/>:<ActivityCard/>}
    </div>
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
        <Advice/>
        {scheduled&&(!synced||active.length>0)&&<Schedule/>}
        {synced&&sessions&&<ActivityCard/>}
        {projects.length>0&&<section className="card progress-card">
          <div className="card-title"><h2>项目进度</h2><button className="view-all" onClick={()=>go('projects')}>查看全部<ChevronRight size={16}/></button></div>
          <ProjectList projects={projects}/>
        </section>}
      </aside>
    </div>
  </div>
}
