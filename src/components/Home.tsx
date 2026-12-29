import { ChevronRight, Info, Sparkles } from 'lucide-react'
import { useApp } from '../context'
import { displayPercent } from '../core/schema'
import { countdown, HOUR } from '../core/quota'
import { QuotaTable, ProjectList, SessionList } from './Lists'
import { ActivityCard } from './Chart'

function Summary(){
  const {stats,open,data,go}=useApp()
  const {available,active,average,today}=stats
  const pct=average===null?'—':displayPercent(average).replace('%','')
  return <section className="summary">
    <button className="average" onClick={()=>open({type:'average'})} aria-label="平均剩余额度的计算方式">平均剩余额度 <Info size={15}/></button>
    <div className="hero-number">{pct}{average!==null&&<span>%</span>}</div>
    <div className="hero-stats">
      <button onClick={()=>go('subscriptions')}><span>可用订阅</span><strong>{available.length}<small> / {active.length}</small></strong></button>
      <button onClick={()=>open({type:'stats'})}><span>今日重置</span><strong>{today}<small> 次</small></strong></button>
      <button onClick={()=>go('projects')}><span>进行中项目</span><strong>{data.projects.filter(p=>p.progress<100).length}<small> 个</small></strong></button>
    </div>
  </section>
}

function Advice(){
  const {stats,open,now,space}=useApp()
  const v=stats.priority
  const soon=v?.nearest.q.next
  const q=v?.nearest.q
  const multi=v?.primary.q.id!==q?.id
  const old=v&&now-v.updatedAt>24*HOUR
  return <button className="card advice" onClick={()=>{
    if(!stats.active.length)open({type:'subscription'})
    else if(!v) open({type:'notifications'})
    else if(old)open({type:'editUsage',id:v.sub.id})
    else open({type:'detail',id:v.sub.id})
  }}>
    <span className="advice-head"><Sparkles size={20} fill="currentColor" strokeWidth={1.45}/>使用建议<ChevronRight size={18}/></span>
    <span className="advice-body">
      {v?old?<>先更新 <strong>{v.sub.name}</strong> 的用量。部分额度已超过一天未更新。</>:v.constrained?<><strong>{v.sub.name}</strong> 的{v.constrained.q.title}仅剩 <strong>{displayPercent(v.constrained.remaining)}</strong>。{q.title}重置后仍受此限制。</>:<>
        优先使用 <strong>{v.sub.name}</strong>，{multi?q.title:''}还剩 <strong>{displayPercent(v.nearest.remaining)}</strong>{soon?'，将在 ': '。'}{soon&&<><strong>{countdown(soon,now)}后</strong>重置。</>}
        {multi&&<>{v.primary.q.title}还剩 {displayPercent(v.remaining)}。</>}
      </>:stats.active.length?'当前可用额度已用尽，点此查看下一次重置。':space==='personal'?'添加订阅后，这里会提示你哪些额度即将重置。':'还没有追踪中的订阅，点击添加。'}
    </span>
  </button>
}

export function Home(){
  const {data,stats,go,open,now}=useApp()
  const projects=data.projects.filter(p=>p.progress<100).slice(0,3)
  const active=stats.active
  return <div className="home-grid">
    <Summary/>
    <ActivityCard/>
    <div className="home-left">
      <QuotaTable items={active}/>
      <section className="card recents">
        <div className="card-title"><h2>最近会话</h2><button className="view-all" onClick={()=>go('sessions')}>查看全部<ChevronRight size={16}/></button></div>
        <SessionList sessions={data.sessions.slice(0,4)} compact/>
      </section>
    </div>
    <aside className="home-right">
      <Advice/>
      <section className="card progress-card">
        <div className="card-title"><h2>项目进度</h2><button className="view-all" onClick={()=>go('projects')}>查看全部<ChevronRight size={16}/></button></div>
        <ProjectList projects={projects}/>
      </section>
      {active.length>0&&<section className="card reset-preview">
        <div className="card-title"><h2>重置日程</h2><button className="view-all" onClick={()=>open({type:'stats'})}>查看全部<ChevronRight size={16}/></button></div>
        <div className="timeline">
          {active.flatMap(v=>v.windows.filter(w=>w.q.next!==null).map(w=>({v,w}))).sort((a,b)=>a.w.q.next!-b.w.q.next!).slice(0,3).map(({v,w})=>
            <button key={w.q.id} onClick={()=>open({type:'detail',id:v.sub.id})}>
              <span>{new Date(w.q.next!).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})}</span>
              <i/><span><strong>{v.sub.name}</strong><small>{w.q.title} · {countdown(w.q.next,now,true)}后</small></span>
            </button>)}
          {!active.some(v=>v.nearest.q.next!==null)&&<p className="hint">尚未设置重置时间</p>}
        </div>
      </section>}
    </aside>
  </div>
}
