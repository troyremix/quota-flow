import {useState} from 'react'
import {Bookmark,Check,Copy} from 'lucide-react'
import {commonLevels,levelName,seriesOf,type LibraryModel} from '../core/modelLibrary'
import {dateStamp} from '../core/quota'

// Vite fingerprints both the small icons and the separate gallery panoramas.
// No model identifier or search term is ever sent to an image service.
const illustrations=import.meta.glob('../art/models/*.webp',{eager:true,import:'default'}) as Record<string,string>
const art=(m:LibraryModel,sky=false)=>illustrations['../art/models/'+m.art+(sky?'-sky':'')+'.webp']
export function Planet({model,size=30}:{model:LibraryModel;size?:number}){
  return <img className="model-planet" alt="" src={art(model)} width={size} height={size}/>
}
function Marker({model,fresh}:{model:LibraryModel;fresh:boolean}){
  return <>{model.primary&&<span className="model-default">默认</span>}{fresh&&model.added&&<span className="badge-new">新增</span>}</>
}
const levelsText=(levels:string[])=>levels.map(levelName).join(' · ')
export function shortLevels(levels:string[]){
  if(/^low,medium,high(,xhigh(,max)?)?$/.test(levels.join(',')))return 'Low – '+levelName(levels.at(-1)!)
  return levels.length>2?levels.length+' 档':levelsText(levels)
}
type Select=(model:LibraryModel,variant?:string)=>void
type ViewProps={
  items:LibraryModel[];fresh:boolean;select:Select
}
type PinProps={
  pins:string[];pin:(model:LibraryModel)=>void;busy:boolean
}

export function ModelList({items,fresh,select,pins,pin,busy}:ViewProps & PinProps){
  const common=commonLevels(items)
  return <>
    {common.length>0&&<div className="model-scale">
      <div><strong>推理强度</strong><span>{items.length===1?'支持':items.length+' 款均支持'} {common.length} 档</span></div>
      <div className="model-levels">{common.map((s,i)=><span key={s}>
        {common.length<=5&&<i aria-hidden>{Array.from({length:i+1},(_,j)=><i key={j} style={{height:4+2*j}}/>)}</i>}{levelName(s)}
      </span>)}</div>
    </div>}
    <div className="model-list">
      {items.map(m=>{
        const pinned=pins.includes(m.key)
        return <div key={m.key} className="model-item">
          <button className="model-name" onClick={()=>select(m)}>
            <Planet model={m}/>
            <span>
              <span className="model-label"><strong>{m.label}</strong><Marker model={m} fresh={fresh}/></span>
              {!common.length&&m.levels.length>0&&<span className="model-efforts">{levelsText(m.levels)}</span>}
            </span>
          </button>
          <button className="model-pin icon-btn" aria-label={'首页置顶 '+m.label} title={pinned?'取消置顶':'置顶到首页'}
            aria-pressed={pinned} disabled={busy} onClick={()=>pin(m)}><Bookmark size={20}/></button>
        </div>
      })}
    </div>
  </>
}

export function ModelGallery({items,fresh,select}:ViewProps){
  return <div className="model-gallery">
    {seriesOf(items).map(group=>{
      const m=group[0]
      const common=commonLevels(group)
      const variants=!m.version&&m.variants.every(v=>v.level)
      return <section className="model-scene" key={m.seriesKey}>
        <img src={art(m,true)} loading="lazy" alt=""/>
        <h3>{m.series}{!m.version&&<Marker model={m} fresh={fresh}/>}</h3>
        {variants?<p>推理强度 · {m.levels.length} 档</p>:common.length>0&&<p>{levelsText(common)}</p>}
        <div className="model-versions">
          {variants?m.variants.map(v=><button key={v.id} aria-label={m.label+' '+levelName(v.level)} onClick={()=>select(m,v.id)}>
            {levelName(v.level)}
          </button>):group.map(row=><button key={row.key} aria-label={row.label} onClick={()=>select(row)}>
            <span>{row.version||'查看标识'}{row.version&&<Marker model={row} fresh={fresh}/>}</span>
            {!common.length&&!!row.levels.length&&<small>{levelsText(row.levels)}</small>}
          </button>)}
        </div>
      </section>
    })}
  </div>
}

export function ModelInfo({model:m,fresh,variant,pins,pin,busy}:PinProps & {model:LibraryModel;fresh:boolean;variant?:string}){
  const [copied,setCopied]=useState('')
  const pinned=pins.includes(m.key)
  async function copy(id:string){
    try{await navigator.clipboard.writeText(id);setCopied(id)}
    catch{setCopied('!')}
  }
  const common=m.variants.length===1&&m.levels.length>0
  return <div className="model-info">
    {!!m.first&&<div className="model-origin"><span>首次检测 · {dateStamp(m.first)}</span><Marker model={m} fresh={fresh}/></div>}
    {common&&<div><h3>推理强度</h3><div className="model-chips">{m.levels.map(s=><span key={s}>{levelName(s)}</span>)}</div></div>}
    <div>
      <h3>{m.variants.length>1?'推理强度与对应标识':'模型标识'}</h3>
      {m.variants.map(v=><div key={v.id} className={'model-id'+(variant===v.id?' chosen':'')}>
        {!common&&v.level&&<b>{levelName(v.level)}</b>}
        <code>{v.id}</code>
        <button className="icon-btn" aria-label={'复制 '+v.id} title="复制模型标识" onClick={()=>void copy(v.id)}>
          {copied===v.id?<Check size={17}/>:<Copy size={17}/>}
        </button>
      </div>)}
      <span role="status" className="copy-status">{copied==='!'?'请长按或选中标识复制':copied?'已复制 '+copied:''}</span>
    </div>
    <button className="btn model-pin-button" aria-pressed={pinned} disabled={busy} onClick={()=>pin(m)}>
      <Bookmark size={18}/>{pinned?'取消首页置顶':'置顶到首页'}
    </button>
    <p className="hint">每个订阅最多置顶 2 款{!pinned&&pins.length===2?'，置顶后可撤销替换。':'。'}</p>
  </div>
}
