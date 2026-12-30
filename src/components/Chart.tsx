import {useState} from 'react'
import {TrendingUp,TrendingDown} from 'lucide-react'
import {activity} from '../core/quota'
import {useApp} from '../context'
import {Menu} from './kit'

type Point={x:number;y:number}
// A horizontal tangent at local extrema avoids overshooting observed values.
function curve(points:Point[]){
  const d=points.map((p,i)=>(points[i+1]?.y??p.y)-p.y)
  const slopes=d.map((v,i)=>i===0?v:i===d.length-1?d[i-1]:v*d[i-1]<=0?0:2*v*d[i-1]/(v+d[i-1]))
  return points.map((p,i)=>{
    if(!i)return 'M'+p.x+' '+p.y
    const prev=points[i-1], dx=(p.x-prev.x)/3
    return 'C'+[prev.x+dx,prev.y+slopes[i-1]/3,p.x-dx,p.y-slopes[i]/3,p.x,p.y].join(' ')
  }).join(' ')
}

export function ActivityCard(){
  const {data,now}=useApp()
  const [span,setSpan]=useState('7')
  const [focus,setFocus]=useState<number|null>(null)
  const days=+span
  const {points,count,previous}=activity(data.sessions,now,days)
  const max=Math.max(...points.map(p=>p.count),1)
  const delta=previous?Math.round((count/previous-1)*100):null
  const xs=points.map((p,i)=>({x:320*i/(days-1),y:78-70*p.count/max}))
  const path=curve(xs)
  const labels=Array.from({length:7},(_,i)=>Math.round((days-1)*i/6))
  const active=focus??days-1
  return <section className="card activity">
    <div className="card-title"><h2>会话趋势</h2>
      <Menu items={[7,14,30].map(n=>({id:String(n),name:'近 '+n+' 天'}))} value={span}
        onChange={n=>{setFocus(null);setSpan(n)}} title="选择统计周期"/>
    </div>
    <div className="chart-summary"><strong>{count}</strong><span>次会话</span>
      {delta!==null&&<span className={'trend'+(delta<0?' down':'')} title={'上个 '+days+' 天为 '+previous+' 次'}>{delta<0?<TrendingDown size={15}/>:<TrendingUp size={15}/>}{Math.abs(delta)}%</span>}
    </div>
    <div className="plot" onMouseLeave={()=>setFocus(null)}>
      <svg viewBox="0 0 320 82" className="curve" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient x1="0%" y1="0%" x2="0%" y2="100%" id="area">
            <stop offset="0%" stopColor="var(--blue)" stopOpacity=".16"/>
            <stop offset="100%" stopColor="var(--blue)" stopOpacity=".005"/>
          </linearGradient>
        </defs>
        {[12,45,78].map(i=><line key={i} x1="0" y1={i} x2="320" y2={i} stroke="var(--line)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>)}
        <path d={path+' L320 82 H0 Z'} fill="url(#area)"/>
        <path d={path} stroke="var(--blue)" fill="none" strokeWidth="2.4" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
      </svg>
      <span className="plot-point" style={{left:active*100/(days-1)+'%',top:xs[active].y*100/82+'%'}}/>
      {focus!==null&&<div className="chart-tip" style={{left:Math.min(84,Math.max(16,active*100/(days-1)))+'%',bottom:Math.max(18,106-xs[active].y*100/82)+'%'}}>{points[active].label} · {points[active].count} 次</div>}
      {points.map((p,i)=><button key={i} aria-label={p.label+' '+p.count+' 次会话'} onFocus={()=>setFocus(i)}
        onPointerEnter={()=>setFocus(i)} onClick={()=>setFocus(i)} onBlur={()=>setFocus(null)}
        style={{left:'max(-12px, '+(i-.5)*100/(days-1)+'%)',right:'max(-12px, '+(days-i-1.5)*100/(days-1)+'%)'}}/>)}
    </div>
    <div className="chart-labels">{labels.map((i,idx)=><span key={i} style={{left:idx*100/6+'%'}}>{i===days-1?'今天':points[i].label}</span>)}</div>
  </section>
}
