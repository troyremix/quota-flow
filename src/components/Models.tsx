import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUpRight,Bookmark,ChevronRight,Download,LayoutGrid,List,Search,X} from 'lucide-react'
import {useApp} from '../context'
import {isRecent,providersLive,type LiveProvider} from '../core/live'
import {emptyCatalog} from '../core/telemetry'
import {exampleModels} from '../core/demo'
import {homeModels,libraryModels,searchModels,togglePin,type LibraryModel} from '../core/modelLibrary'
import type {LibraryPreferences} from '../core/schema'
import {privateSync} from '../core/storage'
import {shortDate} from '../core/quota'
import {newsResponse,official,type News} from '../core/news'
import {Logo,Sheet} from './kit'
import {ModelGallery,ModelInfo,ModelList,Planet,shortLevels} from './ModelViews'

const brand=(p:LiveProvider)=>p==='codex'?'Codex':'Antigravity'
const latest='https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlowSetup.exe'
function useModels(provider:LiveProvider){
  const {live,now,space}=useApp()
  const demo=space==='demo'
  const feed=demo?null:live.feed
  const info=feed?.insights,s=feed?.[provider],c=demo?exampleModels(provider):info?.[provider]??emptyCatalog()
  const older=!!feed?.receivedAt&&info?.assistant!==2
  const fresh=!!s&&isRecent(s,now)&&live.status==='ready'&&!older&&c.state==='ok'&&now-c.at<=30*60000
  const groups=libraryModels(provider,c,now)
  const added=fresh?groups.filter(m=>m.added).length:0
  const status=demo?'示例数据':older?'需升级助手':!feed?'未连接':c.state==='login'?'等待登录':
    c.state==='error'?'读取失败':!c.at?'等待检测':!fresh?'上次检测':'已同步'
  return {groups,added,fresh,c,status,older,now,demo}
}

export function ModelsRow({provider,preview=false}:{provider:LiveProvider;preview?:boolean}){
  const {open,base}=useApp()
  const {groups,added,fresh,status,demo}=useModels(provider)
  const show=preview&&groups.length>0
  const {items,pinned}=homeModels(groups,base.modelLibrary?.[provider]??[])
  const label=demo?'示例模型':groups.length&&!fresh?'上次可选模型':show&&pinned?'置顶模型':'可选模型'
  const row=<button className="model-row" aria-label={brand(provider)+' 可选模型'} onClick={()=>open({type:'models',provider})}>
    <span>{label}</span>
    {added>0&&<b className="badge-new">新增 {added}</b>}
    <small>{groups.length?(show?'全部 ':'')+groups.length+' 款':status}</small><ChevronRight size={16}/>
  </button>
  if(!show)return row
  return <div className="model-preview">
    {row}
    {items.map(m=><button className="model-feature" key={m.key} onClick={()=>open({type:'models',provider,modelKey:m.key})}>
      <Planet model={m} size={25}/><strong>{m.label}</strong>
      {!!m.levels.length&&<small>{shortLevels(m.levels)}</small>}
    </button>)}
  </div>
}

type Feedback={text:string;undo?:{provider:LiveProvider;pins:string[]}}
export function Models({provider,modelKey}:{provider:LiveProvider;modelKey?:string}){
  const {open,base,save,space}=useApp()
  const [chosen,choose]=useState(provider)
  const [selection,select]=useState<{key:string;variant?:string}|undefined>(modelKey?{key:modelKey}:undefined)
  const [searching,search]=useState(false)
  const [query,setQuery]=useState('')
  const [message,report]=useState<Feedback>()
  const [busy,setBusy]=useState(false)
  const scroll=useRef<{top:number;index:number}|null>(null)
  const root=useRef<HTMLDivElement>(null)
  const sources={codex:useModels('codex'),gemini:useModels('gemini')}
  const {groups,c,fresh,now,older,status,demo}=sources[chosen]
  const prefs=base.modelLibrary??{}
  const gallery=prefs.view==='gallery'
  const pins=prefs[chosen]??[]
  const absent=c.absent.filter(m=>m.confirmed)
  const items=searchModels(groups,query)
  const detail=groups.find(m=>m.key===selection?.key)
  const subtitle=brand(chosen)+(demo?' · 示例数据':c.at?' · '+shortDate(c.at,now)+(fresh?' 更新':' 记录'):' · '+status)
  useEffect(()=>{
    if(!message)return
    const t=setTimeout(()=>report(undefined),message.undo?5000:3200)
    return ()=>clearTimeout(t)
  },[message])
  useLayoutEffect(()=>{
    if(!selection&&root.current&&scroll.current){
      const body=root.current.parentElement!
      body.scrollTop=scroll.current.top
      root.current.querySelectorAll('button')[scroll.current.index]?.focus({preventScroll:true})
      scroll.current=null
    }
  },[selection])
  async function persist(next:LibraryPreferences,feedback?:Feedback){
    if(busy)return
    setBusy(true)
    try{await save({...base,modelLibrary:next},'',space,true);report(feedback)}
    catch(e){report({text:e instanceof Error?e.message:'未能保存偏好，请重试'})}
    finally{setBusy(false)}
  }
  function pin(m:LibraryModel){
    const next=togglePin(groups,pins,m.key)
    const old=groups.find(row=>pins.includes(row.key)&&!next.includes(row.key))
    const text=pins.includes(m.key)?'已取消置顶':old?'已替换 '+old.label:'已置顶到首页'
    void persist({...prefs,[chosen]:next},{text,undo:{pins,provider:chosen}})
  }
  const feedback=message&&<div className="model-feedback" role="status"><span>{message.text}</span>
    {message.undo&&<button disabled={busy} onClick={()=>{
      const restore=message.undo!
      void persist({...prefs,[restore.provider]:restore.pins},{text:'已撤销'})
    }}>撤销</button>}
  </div>
  function show(m:LibraryModel,variant?:string){
    const el=root.current!
    const index=Array.from(el.querySelectorAll('button')).findIndex(btn=>btn===document.activeElement)
    scroll.current={top:el.parentElement!.scrollTop,index}
    select({key:m.key,variant})
  }
  function providerTab(p:LiveProvider){
    choose(p);setQuery('');report(undefined)
    if(root.current)root.current.parentElement!.scrollTop=0
  }
  const pinProps={pins,pin,busy}
  const viewProps={items,select:show,fresh}
  if(selection){
    const pinned=!!detail&&pins.includes(detail.key)
    const pinLabel=pinned?'取消首页置顶':'置顶到首页'
    return <Sheet key="info" title={detail?.label??'模型已更新'} subtitle={subtitle} back={!modelKey&&(()=>select(undefined))}
      className="model-detail" icon={detail&&<Planet model={detail} size={42}/>}
      actions={detail&&<button type="button" className="icon-btn model-pin-button" disabled={busy} aria-label={pinLabel}
        aria-pressed={pinned} title={pinLabel} onClick={()=>pin(detail)}><Bookmark size={20}/></button>}>
      {!fresh&&!demo&&<p className="model-stale">上次检测结果，当前可用性待确认。</p>}
      {detail?<ModelInfo model={detail} fresh={fresh} variant={selection.variant}/>:<p>最近一次检测未列出这个模型。</p>}
      {feedback}
    </Sheet>
  }
  return <Sheet key="catalog" title={gallery?'系列画廊':'全部模型'} className={'library'+(gallery?' gallery':'')}
    actions={<>
      <button className="icon-btn model-find" aria-label={searching?'关闭搜索':'搜索模型'} onClick={()=>{search(!searching);setQuery('')}}>
        {searching?<X size={19}/>:<Search size={19}/>}
      </button>
      <button className="icon-btn view-choice" disabled={busy} aria-label={gallery?'切换到清单':'切换到画廊'} title={gallery?'切换到清单':'切换到画廊'}
        onClick={()=>{void persist({...prefs,view:gallery?'list':'gallery'});if(root.current)root.current.parentElement!.scrollTop=0}}>
        {gallery?<List size={20}/>:<LayoutGrid size={19}/>}
      </button>
    </>}>
    <div className="model-sheet" ref={root}>
      <div className="model-sources" role="group" aria-label="模型来源">
        {providersLive.map(p=><button key={p} aria-pressed={p===chosen} onClick={()=>providerTab(p)} aria-label={brand(p)}>
          <Logo provider={p==='gemini'?'antigravity':p} size={22}/>{brand(p)}
          {sources[p].groups.length>0&&<span>{sources[p].groups.length}</span>}
        </button>)}
      </div>
      {searching&&<div className="library-search"><Search size={17}/><input type="search" value={query} autoFocus
        placeholder="搜索模型名称或标识" aria-label="搜索模型名称或标识" onChange={e=>setQuery(e.target.value)}/></div>}
      {demo&&<p className="library-caption">示例空间 · 演示模型采用公开评测，可选范围以个人账号为准。</p>}
      {!fresh&&!demo&&<div className="source-note">
        <strong>{c.at?'上次可选模型 · '+shortDate(c.at,now):status}</strong>
        <p>{older?'Windows 助手 2.0 可自动检测模型。请先从托盘退出旧助手，再安装新版。':
          status==='未连接'?'连接 Windows 同步助手后，可查看账号在官方客户端里能选择的模型。':
          status==='等待登录'?'请在电脑上的 '+brand(chosen)+' CLI 登录订阅账号。':
          c.at?'最近一次检测未更新，当前可用性待确认。':'尚未收到模型列表。可在 Windows 托盘点「立即检测模型」。'}</p>
        {older?<a className="text-btn" href={latest} target="_blank" rel="noopener noreferrer"><Download size={16}/>下载 Windows 助手 2.0</a>:
          <button className="text-btn" onClick={()=>open({type:'live'})}>同步设置<ChevronRight size={16}/></button>}
      </div>}
      {items.length>0?(gallery?<ModelGallery {...viewProps}/>:<ModelList {...viewProps} {...pinProps}/>):
        !!groups.length&&<p className="nothing-found" role="status">没有匹配的模型</p>}
      {groups.length>0&&<p className="library-caption">
        {demo?'示例偏好仅保存在本机。':(fresh?'更新于 '+shortDate(c.at,now)+'。':'')+'不同模型可能共用额度。'}
        {gallery?'点版本或强度查看标识。':'点书签可在首页置顶，最多 2 款。'}
      </p>}
      {absent.length>0&&<section className="model-absent"><h3>连续两次未列出 · {absent.length} 项</h3>
        {absent.map(m=><p key={m.id}>{m.name} <small>自 {shortDate(m.absent,now)}</small></p>)}
      </section>}
      <button className="report-link" onClick={()=>open({type:'news',provider:chosen})}>官方模型动态<ChevronRight size={16}/></button>
      {fresh&&<p className="library-caption">「新增」标记近 7 天首次检测到的模型，首次同步不标记。助手运行时约每 15 分钟检查一次。</p>}
    </div>
    {feedback}
  </Sheet>
}

function cachedNews(){
  try{return newsResponse.parse(JSON.parse(localStorage.getItem('quotaflow:launches')??''))}catch{return null}
}
export function NewsSheet({provider}:{provider?:LiveProvider}){
  const [chosen,choose]=useState(provider??'codex')
  const [news,setNews]=useState<News|null>(cachedNews)
  const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading')
  const {now}=useApp()
  useEffect(()=>{
    if(!privateSync)return
    const ctrl=new AbortController()
    const timeout=window.setTimeout(()=>ctrl.abort(),15000)
    fetch(new URL('api/model-news',document.baseURI),{headers:{'X-QuotaFlow':'1'},signal:ctrl.signal,cache:'no-store',redirect:'error'})
      .then(async res=>{
        if(!res.ok)throw Error()
        const latest=newsResponse.parse(await res.json())
        setNews(latest)
        setStatus('ready')
        try{localStorage.setItem('quotaflow:launches',JSON.stringify(latest))}catch{}
      }).catch(()=>setStatus('error')).finally(()=>clearTimeout(timeout))
    return ()=>{clearTimeout(timeout);ctrl.abort()}
  },[])
  const result=news?.[chosen]
  return <Sheet title="官方模型动态" subtitle="平台发布记录，实际可选模型以账号检测为准">
    <div className="form-grid">
      <div className="tabs v2-tabs">{providersLive.map(p=><button key={p} aria-pressed={p===chosen} className={p===chosen?'active':''} onClick={()=>choose(p)}>{brand(p)}</button>)}</div>
      {privateSync&&result?.items.length?<div className="setting-list">{result.items.map(m=>
        <a className="news-item" key={m.title} target="_blank" rel="noopener noreferrer" href={official[chosen]+m.anchor}>
          <span><small>{new Date(m.date).toISOString().slice(0,10)}</small><strong>{m.title}</strong></span><ArrowUpRight size={17}/>
        </a>)}</div>:privateSync&&<p className="hint">{status==='loading'?'正在读取发布日志…':'暂时无法读取发布记录'}</p>}
      {privateSync&&result?.at?<p className="hint">{status==='error'||now-result.at>7*3600000?'上次读取':'更新于'} {shortDate(result.at,now)} · 仅收录可识别的模型发布条目</p>:null}
      <a className="text-btn" target="_blank" rel="noopener noreferrer" href={official[chosen]}>查看 {brand(chosen)} 官方日志<ArrowUpRight size={16}/></a>
    </div>
  </Sheet>
}
