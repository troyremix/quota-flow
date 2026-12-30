import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type SelectHTMLAttributes } from 'react'
import { ArrowDownWideNarrow, Bot, Box, Check, ChevronDown, ChevronLeft, CircleAlert, CodeXml, Ellipsis, FileText, Globe2, Layers, Palette, Pencil, Plus, Rocket, Search, Smartphone, X, type LucideIcon } from 'lucide-react'
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg'
import openai from '@lobehub/icons-static-svg/icons/openai.svg'
import codex from '@lobehub/icons-static-svg/icons/codex-color.svg'
import antigravity from '@lobehub/icons-static-svg/icons/antigravity-color.svg'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg'
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg'
import copilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg'
import kimi from '@lobehub/icons-static-svg/icons/kimi-color.svg'
import perplexity from '@lobehub/icons-static-svg/icons/perplexity-color.svg'
import grok from '@lobehub/icons-static-svg/icons/grok.svg'
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg'
import doubao from '@lobehub/icons-static-svg/icons/doubao-color.svg'
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg'
import windsurf from '@lobehub/icons-static-svg/icons/windsurf.svg'
import trae from '@lobehub/icons-static-svg/icons/trae-color.svg'
import mistral from '@lobehub/icons-static-svg/icons/mistral-color.svg'
import zhipu from '@lobehub/icons-static-svg/icons/zhipu-color.svg'
import type {Project,Provider} from '../core/schema'
import {useApp} from '../context'

const icons={antigravity,claude,chatgpt:openai,codex,gemini,cursor,copilot,deepseek,kimi,perplexity,grok,qwen,doubao,opencode,windsurf,trae,mistral,zhipu}
export function Logo({provider,size=42}:{provider:Provider|'antigravity';size?:number}){
  return <span aria-hidden className={'logo logo-'+provider} style={{'--sz':size+'px'} as CSSProperties}>
    {provider==='custom'?<Bot size={size*.63}/>:<img src={icons[provider]} alt=""/>}
  </span>
}
export const projectMarks={box:Box,code:CodeXml,palette:Palette,file:FileText,rocket:Rocket,layers:Layers,globe:Globe2,phone:Smartphone}
export function ProjectMark({item,size=40}:{item:Pick<Project,'icon'|'color'>;size?:number}){
  const Icon=projectMarks[item.icon]
  return <span className={'pmark tone-'+item.color} style={{width:size,height:size}}><Icon size={Math.floor(size*.52)} /></span>
}

export function Bar({color,value,label}:{color?:string;value:number;label:string}){
  const pct=Math.min(100,Math.max(0,value))
  return <span className="bar" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
    <span style={{width:pct+'%',background:color}}/>
  </span>
}

export function More({onClick,name}:{onClick:()=>void;name:string}){
  return <button className="icon-btn more" onClick={onClick} aria-label={name} title={name}><Ellipsis size={21}/></button>
}
export function Edit({onClick}:{onClick:()=>void}){
  return <button className="btn subtle sm" onClick={onClick}><Pencil size={16}/>编辑</button>
}

type Item={id:string;name:string;icon?:LucideIcon;danger?:boolean}
export function Menu({items,onChange,value,title,sort=false,trigger,className=''}:{
  items:Item[];onChange:(s:string)=>void;value?:string;title:string;sort?:boolean;trigger?:ReactNode;className?:string
}){
  const [show,setShow]=useState(false)
  const holder=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!show)return
    const close=(e:Event)=>{if(!holder.current?.contains(e.target as Node))setShow(false)}
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setShow(false);holder.current?.querySelector('button')?.focus()}}
    document.addEventListener('pointerdown',close)
    document.addEventListener('focusin',close)
    document.addEventListener('keydown',key)
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('focusin',close);document.removeEventListener('keydown',key)}
  },[show])
  return <div className={'menu '+className} ref={holder}>
    <button aria-label={title} aria-expanded={show} className={trigger?'menu-trigger':sort?'menu-btn sort':'menu-btn'} onClick={()=>setShow(!show)}>
      {trigger||<>{sort&&<ArrowDownWideNarrow size={16}/>}<span>{items.find(x=>x.id===value)?.name || title}</span><ChevronDown size={15}/></>}
    </button>
    {show&&<div className="menu-options">
      {items.map(item=><button key={item.id} className={(item.id===value?'active ':'')+(item.danger?'danger':'')} onClick={()=>{setShow(false);onChange(item.id)}}>
        {item.icon&&<item.icon size={17}/>}<span>{item.name}</span>{item.id===value&&<Check size={16}/>}
      </button>)}
    </div>}
  </div>
}

export function SearchField({value,onChange,placeholder}:{value:string;onChange:(s:string)=>void;placeholder:string}){
  return <div className="search">
    <Search size={18}/><input value={value} type="search" onChange={e=>onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}/>
    {value&&<button aria-label="清空搜索" onClick={()=>onChange('')}><X size={17}/></button>}
  </div>
}

export function Select(props:SelectHTMLAttributes<HTMLSelectElement>){
  return <span className="select"><select {...props}/><ChevronDown size={17}/></span>
}

export function Empty({icon:Icon=Box,title,description,action,label,compact=false}:{
  icon?:LucideIcon;title:string;description?:string;action?:()=>void;label?:string;compact?:boolean
}){
  return <div className={'empty'+(compact?' compact':'')}><span><Icon size={26}/></span>
    <h3>{title}</h3>{description&&<p>{description}</p>}
    {action&&<button className="btn secondary" onClick={action}><Plus size={17}/>{label}</button>}
  </div>
}

export function ErrorLine({text}:{text?:string}){
  return text?<div role="alert" className="error-line"><CircleAlert size={17}/><span>{text}</span></div>:null
}

export function Sheet({title,icon,children,foot,subtitle,back,wide=false,onCancel,actions,className=''}:{
  title:string;icon?:ReactNode;children:ReactNode;foot?:ReactNode;subtitle?:ReactNode;back?:boolean|(()=>void);wide?:boolean;onCancel?:()=>void
  actions?:ReactNode;className?:string
}){
  const app=useApp()
  const ref=useRef<HTMLDialogElement>(null)
  const id=useId()
  // Restore focus while the sheet is still mounted. A passive cleanup can
  // steal the user's next keystroke after the search field is already active.
  useLayoutEffect(()=>{
    const el=ref.current!
    const focused=document.activeElement as HTMLElement|null
    el.showModal()
    el.querySelector<HTMLElement>('.sheet-head h2')?.focus({preventScroll:true})
    el.scrollTop=0
    return ()=>{
      const inside=el.contains(document.activeElement)||document.activeElement===document.body
      el.close()
      if(inside&&focused?.isConnected&&document.activeElement===document.body)focused.focus({preventScroll:true})
    }
  },[])
  const dismiss=onCancel||app.close
  return <dialog ref={ref} className={'sheet'+(wide?' wide':'')+' '+className} aria-labelledby={id}
    onCancel={e=>{e.preventDefault();if(typeof back==='function')back();else dismiss()}} onClick={e=>{if(e.target===e.currentTarget)dismiss()}}>
    <div className="sheet-inner">
      <div className="sheet-head">
        {back&&<button className="icon-btn back" type="button" onClick={typeof back==='function'?back:app.back} aria-label="返回"><ChevronLeft size={22}/></button>}
        {icon}<div><h2 id={id} tabIndex={-1}>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
        {actions}
        <button className="icon-btn close" type="button" aria-label="关闭" onClick={dismiss}><X size={20}/></button>
      </div>
      <div className="sheet-body">{children}</div>
      {foot&&<div className="sheet-foot">{foot}</div>}
    </div>
  </dialog>
}

export function SaveFooter({onSave,label='保存',cancel,error,danger=false,disabled=false,leading}:{
  onSave:()=>void|Promise<void>;label?:string;cancel?:()=>void;error?:string;danger?:boolean;disabled?:boolean;leading?:ReactNode
}){
  const {back}=useApp()
  const [busy,setBusy]=useState(false)
  const [fail,setFail]=useState('')
  async function submit(){
    setBusy(true)
    setFail('')
    try {await onSave()}catch(e){setFail(e instanceof Error?e.message:'保存失败，请重试')}
    finally {setBusy(false)}
  }
  return <><ErrorLine text={error||fail}/><div className="btn-row">
    {leading}<button type="button" className="btn secondary" onClick={cancel||back}>取消</button>
    <button type="button" className={'btn '+(danger?'destructive':'primary')} disabled={busy||disabled} onClick={submit}>{busy?'正在保存…':label}</button>
  </div></>
}
export function Confirm({title,children,yes='确认删除',cancel,onConfirm,danger=true}:{
  title:string;children:ReactNode;yes?:string;cancel:()=>void;onConfirm:()=>void|Promise<void>;danger?:boolean
}){
  return <Sheet title={title} onCancel={cancel} foot={<SaveFooter onSave={onConfirm} label={yes} danger={danger} cancel={cancel}/>}>
    <div className="prose">{children}</div>
  </Sheet>
}
