import {useEffect,useRef,useState} from 'react'
import {ChevronDown, X} from 'lucide-react'
import {digit, type Period, type Quota,round,displayPercent,periods} from '../core/schema'
import {dateInput,dateValue,nextDefault,periodLabels, scheduleName} from '../core/quota'
import {setNext} from '../core/edit'
import {Select} from './kit'

export function NumberBox({value,onChange,max=1e15,min=0,whole=false,unit,label,placeholder='0',disabled}:{
  value:number|null;onChange:(value:number|null)=>void;max?:number;min?:number;whole?:boolean;unit?:string;label:string;placeholder?:string;disabled?:boolean
}){
  const [text,setText]=useState(value===null?'':String(value))
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(input.current===document.activeElement && text==='')return
    if(value===null)setText('')
    else if(text==='' || Number(text)!==value)setText(String(value))
  },[value]) // Keep a trailing decimal point while the user is typing.
  function change(v:string){
    const next=v.replace(/[,，。]/g,'.')
    if(next===''){setText('');onChange(null);return}
    if(!/^\d+(\.\d{0,6})?$/.test(next)|| (whole&&next.includes('.')))return
    const amount=Number(next)
    if(amount>max){setText(String(max));onChange(max);return}
    setText(next)
    onChange(amount)
  }
  return <span className="number-box"><input ref={input} inputMode={whole?'numeric':'decimal'} type="text" value={text}
    placeholder={placeholder} onChange={e=>change(e.target.value)} aria-label={label} disabled={disabled}
    onBlur={()=>{if(value!==null){setText(String(Math.max(min,value)));if(value<min)onChange(min)}}}/>
    {unit&&<span>{unit}</span>}</span>
}
export function DateBox({value,change,label,min,max}:{value:number|null;change:(value:number|null)=>void;label:string;min?:number;max?:number}){
  return <input type="datetime-local" aria-label={label} value={value!==null&&Number.isFinite(value)?dateInput(value):''}
    onChange={e=>change(e.target.value?dateValue(e.target.value):null)} min={min?dateInput(min):undefined} max={max?dateInput(max):undefined}/>
}
export function UsageFields({q,set}:{q:Quota;set:(q:Quota)=>void}){
  const [left,setLeft]=useState(false)
  const used=left?Math.max(0,round(q.cap-q.used)):q.used
  const percent=q.cap===0?0:Math.max(0,Math.min(100,used*100/q.cap))
  const change=(n:number)=>set({...q,used:round(left?q.cap-n:n)})
  return <div className="usage-fields">
    <div className="usage-entry">
      <div className="tabs mini">
        <button aria-pressed={!left} className={!left?'active':''} onClick={()=>setLeft(false)}>已用</button>
        <button aria-pressed={left} className={left?'active':''} onClick={()=>setLeft(true)}>剩余</button>
      </div>
      <NumberBox key={left?'left':'used'} label={q.title+(left?'剩余':'已用')} value={used} max={q.cap} unit={q.unit} onChange={v=>change(v||0)}/>
    </div>
    <input type="range" aria-label={q.title+(left?'剩余比例':'已用比例')} value={percent} min={0} max={100}
      onChange={e=>change(round(+e.target.value*q.cap/100))} style={{'--fill':percent+'%'} as React.CSSProperties}/>
    <div className="range-meta"><span>已用 {displayPercent(q.cap?q.used*100/q.cap:0)}</span>
      <span>剩余 {digit(Math.max(0,q.cap-q.used))}{q.unit} / {digit(q.cap)}{q.unit}</span>
    </div>
  </div>
}

export function QuotaFields({q,set,remove,index}:{q:Quota;set:(q:Quota)=>void;remove?:()=>void;index:number}){
  const [open,toggle]=useState(index===0)
  const now=Date.now()
  function changePeriod(period:Period){
    const currentDefault=q.title===q.hours+' 小时额度'||q.title===periodLabels[q.period]+'额度'||q.title==='可用额度'
    const title=currentDefault?(period==='hours'?q.hours+' 小时额度':period==='manual'?'可用额度':periodLabels[period]+'额度'):q.title
    set(setNext({...q,period,title},nextDefault(period,now,q.hours)))
  }
  const custom=!['%','次','条','积分','tokens','USD'].includes(q.unit)
  return <div className="field-card">
    <div className="card-toggle"><button onClick={()=>toggle(!open)} aria-expanded={open}>
      <strong>{q.title||'额度 '+(index+1)}</strong><small>{scheduleName(q)}</small><ChevronDown className={open?'up':''} size={17}/>
    </button>{remove&&<button className="icon-btn" onClick={remove} aria-label="移除这项额度"><X size={17}/></button>}</div>
    {open&&<div className="form-grid">
      <label>额度名称<input value={q.title} maxLength={64} onChange={e=>set({...q,title:e.target.value})} placeholder="如每周额度"/></label>
      <div className="pair">
        <label>单位<Select value={custom?'custom':q.unit} onChange={e=>{
          const unit=e.target.value==='custom'?'':e.target.value
          set({...q,unit,cap:unit==='%'?100:q.cap,used:unit==='%'?round(100*q.used/(q.cap||1)):q.used})
        }}>
          {['%','次','条','积分','tokens','USD'].map(u=><option key={u}>{u}</option>)}<option value="custom">自定义</option>
        </Select></label>
        <label>总额度<NumberBox value={q.cap} onChange={cap=>set({...q,cap:cap||0})} disabled={q.unit==='%'} label="总额度"/></label>
      </div>
      {custom&&<label>自定义单位<input value={q.unit} maxLength={16} onChange={e=>set({...q,unit:e.target.value})} placeholder="如 图片"/></label>}
      <UsageFields q={q} set={set}/>
      {q.cap>0&&q.used>q.cap&&<p className="error-line">已用量超过新上限，请核对用量或总额度。</p>}
      <div className="pair">
        <label>重置周期<Select value={q.period} onChange={e=>changePeriod(e.target.value as Period)}>
          {periods.map(p=><option key={p} value={p}>{periodLabels[p]}</option>)}
        </Select></label>
        {q.period==='hours'?<label>间隔<NumberBox value={q.hours} label="间隔小时" unit="小时" whole min={1} max={8760} onChange={v=>{
          const hours=v||1
          const title=q.title===q.hours+' 小时额度'?hours+' 小时额度':q.title
          set(setNext({...q,hours,title},nextDefault('hours',now,hours)))
        }}/></label>:<label>已重置次数<NumberBox label="已重置次数" value={q.count} whole max={9999999} onChange={v=>set({...q,count:v||0})}/></label>}
      </div>
      {q.period!=='manual'&&<label>下次重置时间<DateBox label={q.title+'下次重置时间'} value={q.next} change={next=>set(setNext(q,next))} min={now}/></label>}
      {q.period==='hours'&&<label>已重置次数<NumberBox label="已重置次数" value={q.count} whole max={9999999} onChange={v=>set({...q,count:v||0})}/></label>}
    </div>}
  </div>
}

export function ProgressField({value,update}:{value:number;update:(n:number)=>void}){
  return <div className="progress-field">
    <div className="form-between"><span>项目进度</span><NumberBox label="进度百分比" value={value} max={100} whole unit="%" onChange={n=>update(n||0)}/></div>
    <input type="range" min={0} max={100} aria-label="项目进度" value={value}
      onChange={e=>update(+e.target.value)} style={{'--fill':value+'%'} as React.CSSProperties}/>
  </div>
}
