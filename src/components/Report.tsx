import {useState} from 'react'
import {ChevronDown,ChevronRight} from 'lucide-react'
import {useApp} from '../context'
import {dateStamp,shortDate,timeSpent} from '../core/quota'
import {livePercent,type Subscription} from '../core/schema'
import {type QuotaSeries,summarize} from '../core/telemetry'
import {fees,fromDay,manualStats,money,seriesFor,sessionSummary} from '../core/report'
import {Logo,Select,Sheet} from './kit'

const pct=(n:number|null)=>n===null?'—':livePercent(n)
function Plot({series}:{series:QuotaSeries}){
  const {now}=useApp()
  const [ts,pick]=useState<number>()
  const start=now-48*3600000
  const points=series.points.filter(([at])=>at>=start&&at<=now)
  const selected=points.find(([at])=>at===ts)??points.at(-1)
  if(!selected)return null
  return <div className={'history-chart '+series.provider}>
    <div className="form-between"><span>48 小时剩余</span><small>{shortDate(selected[0],now)} · {pct(selected[1])}</small></div>
    <div className="history-scatter" role="group" aria-label="剩余额度采样">
      <svg viewBox="0 0 400 82" preserveAspectRatio="none" aria-hidden>
        {[4,41,78].map(y=><line x1="0" x2="400" y1={y} y2={y} key={y} stroke="var(--border)" strokeDasharray="3 4"/>)}
        {points.map(([at,balance])=>{
          const x=4+392*(at-start)/(now-start)
          return <line key={at} x1={x} x2={x} y1={78-74*balance/100} y2="78.5" strokeWidth={selected[0]===at?4:2.4} stroke="currentColor" strokeLinecap="round" opacity={selected[0]===at?1:.55}/>
        })}
      </svg>
      {points.length>1&&<input type="range" min={0} max={points.length-1} value={points.indexOf(selected)}
        aria-label="选择采样时间" aria-valuetext={shortDate(selected[0],now)+' 剩余 '+pct(selected[1])}
        onChange={e=>pick(points[+e.target.value][0])}/>}
    </div>
    <div className="form-between"><small>48 小时前</small><small>现在</small></div>
  </div>
}
function Measurements({item,days}:{item:QuotaSeries;days:number}){
  const {now}=useApp()
  const {used,remaining,valid,exhausted,missing}=summarize(item,now,days,fromDay(now,days))
  return <>
    <div className="report-metrics">
      <div><small>平均已用</small><strong>{pct(used)}</strong></div>
      <div><small>重置前剩余</small><strong>{pct(remaining)}</strong></div>
      <div><small>用尽周期</small><strong>{exhausted} <small>次</small></strong></div>
    </div>
    <div className="cycle-note">已确认重置 {valid.length+missing} 次 · 有效读数 {valid.length} 次{missing?' · 缺少 '+missing+' 次':''}</div>
    <Plot series={item}/>
    {!!valid.length&&<details className="cycle-list">
      <summary>重置前读数<ChevronDown size={16}/></summary>
      {valid.slice().reverse().map(({at,left})=><div className="form-between" key={at}><small>{dateStamp(at)}</small><span>已用 {pct(100-left)} · 剩余 {pct(left)}</span></div>)}
    </details>}
  </>
}
function PlanReport({sub,days}:{sub:Subscription;days:number}){
  const {links,now,live,data,open,go}=useApp()
  const link=links.get(sub.id)
  const [index,pick]=useState(0)
  const windows=link?seriesFor(link,live.feed?.insights?.series??[]):[]
  const window=windows[index]??windows[0]
  const account=sessionSummary(data,sub,now,days)
  const manual=!link&&manualStats(data,sub,now,days)
  return <section className="report-section">
    <div className="report-header">
      <Logo provider={link?.provider==='gemini'?'antigravity':sub.provider} size={34}/>
      <strong>{sub.name}</strong><small>{link?'自动同步':sub.paused?'已暂停':'手动记录'}</small>
    </div>
    {window?<><Select aria-label={sub.name+' 额度窗口'} value={windows.indexOf(window)} onChange={e=>pick(Number(e.target.value))}>
      {windows.map(({label},i)=><option key={i} value={i}>{label}</option>)}
    </Select><Measurements key={window.label} item={window.item} days={days}/></>:manual?
      <p className="cycle-note">记录重置 {manual.resets} 次 · 用量校准 {manual.recorded} 次</p>:
      <p className="cycle-note">尚无自动采样记录</p>}
    <dl className="kv">
      <div><dt>会话 / 活跃天数</dt><dd>{account.count} 次 / {account.days} 天</dd></div>
      {account.minutes>0&&<div><dt>已记时长</dt><dd>{timeSpent(account.minutes)}</dd></div>}
      <div><dt>折合月费</dt><dd>{!sub.paused&&account.monthly!==null?money(account.monthly,sub.currency):sub.paused?'已暂停':'未填写'}</dd></div>
      {account.costPerDay!==null&&<div><dt>本月每活跃日 · {account.monthDays} 天</dt><dd>{money(account.costPerDay,sub.currency)}</dd></div>}
    </dl>
    <div className="form-between">
      <button className="text-btn" onClick={()=>go('sessions',{subId:sub.id})}>查看会话<ChevronRight size={14}/></button>
      <button className="text-btn" onClick={()=>link?open({type:'livePlan',id:sub.id}):open({type:'subscription',sub})}>套餐与费用<ChevronRight size={14}/></button>
    </div>
  </section>
}

export function Report({id}:{id?:string}){
  const {data,stats,links}=useApp()
  const [days,choose]=useState(7)
  const plans=id?data.subs.filter(s=>s.id===id):stats.plans
  const monthly=fees(plans)
  return <Sheet title="用量报告" subtitle={id?plans[0]?.name:'使用中订阅 · '+plans.length+' 个'}>
    <div className="form-grid">
      <div className="tabs v2-tabs">{[7,30].map(d=><button key={d} aria-pressed={days===d} className={days===d?'active':''} onClick={()=>choose(d)}>近 {d} 天</button>)}</div>
      {!id&&monthly&&<div className="form-between report-cost"><small>合计月费</small><strong>{monthly}</strong></div>}
      {plans.map(s=><PlanReport key={s.id} sub={s} days={days}/>)}
      {!plans.length&&<p className="hint">暂无使用中的订阅。</p>}
      {plans.some(s=>links.has(s.id))&&<p className="hint">按窗口独立统计。仅用重置前 3 分钟内最后一次读数计算平均已用与剩余。用尽周期统计曾读到 0% 的已结束周期。图中每半小时保留一次实际读数，空白表示缺少数据。</p>}
      {plans.length>0&&<p className="hint">活跃天数按会话日期去重，自动会话使用最后活动日期。本月每活跃日费用为折合月费除以本月有记录的天数。年费除以 12，币种分开显示。未填价格不计入合计。</p>}
    </div>
  </Sheet>
}
