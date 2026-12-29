import {useEffect,useState} from 'react'
import {ArrowUpRight,ChevronDown,ChevronRight,Download} from 'lucide-react'
import {useApp} from '../context'
import {isRecent,providersLive,type LiveProvider} from '../core/live'
import {emptyCatalog,modelGroups} from '../core/telemetry'
import {privateSync} from '../core/storage'
import {dateStamp,shortDate} from '../core/quota'
import {newsResponse,official,type News} from '../core/news'
import {Logo,Sheet} from './kit'

const brand=(p:LiveProvider)=>p==='codex'?'Codex':'Antigravity'
const latest='https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlowSetup.exe'
function useModels(provider:LiveProvider){
  const {live,now,space}=useApp()
  const feed=space==='personal'?live.feed:null
  const info=feed?.insights,s=feed?.[provider],c=info?.[provider]??emptyCatalog()
  const older=!!feed?.receivedAt&&info?.assistant!==2
  const fresh=!!s&&isRecent(s,now)&&live.status==='ready'&&!older&&c.state==='ok'&&now-c.at<=30*60000
  const groups=modelGroups(provider,c,now)
  const added=fresh?groups.filter(m=>m.added).length:0
  const status=older?'需升级助手':!feed?'未连接':c.state==='login'?'等待登录':
    c.state==='error'?'读取失败':!c.at?'等待检测':!fresh?'上次检测':'已同步'
  return {groups,added,fresh,c,status,older,now}
}

export function ModelsRow({provider}:{provider:LiveProvider}){
  const {open}=useApp()
  const {groups,added,fresh,status}=useModels(provider)
  return <button className="model-row" aria-label={brand(provider)+' 可选模型'} onClick={()=>open({type:'models',provider})}>
    <span>{groups.length&&!fresh?'上次可选模型':'可选模型'}</span>
    <small>{groups.length?groups.length+' 款':status}</small>
    {added>0&&<b className="badge-new">新增 {added}</b>}<ChevronRight size={16}/>
  </button>
}
export function Models({provider}:{provider:LiveProvider}){
  const {open}=useApp()
  const {groups,c,fresh,now,older,status}=useModels(provider)
  const absent=c.absent.filter(m=>m.confirmed)
  return <Sheet title={brand(provider)} icon={<Logo provider={provider==='gemini'?'antigravity':provider} size={38}/>}
    subtitle={brand(provider)+' CLI · '+(c.at?shortDate(c.at,now)+(fresh?' 更新':' 记录'):status)}>
    <div className="form-grid model-sheet">
      {groups.length>0&&<div>
        <p className="model-count">{fresh?'可选模型':'上次可选模型'} · {groups.length} 款</p>
        <div className="model-list">
          {groups.map(m=><details key={m.key}>
            <summary><strong>{m.title}</strong>{fresh&&m.added&&<b className="badge-new">新增</b>}
              {m.primary&&<small>默认</small>}<ChevronDown size={17}/></summary>
            <div className="model-info">
              <small>{m.variants.length>1?'推理强度与对应标识':'模型标识'}</small>
              {m.variants.map(v=><div key={v.id}><code>{v.id}</code>
                {!!v.efforts.length&&<p>推理强度 · {v.efforts.join(' / ')}</p>}</div>)}
              <small>首次检测 · {dateStamp(m.first)}</small>
            </div>
          </details>)}
        </div>
      </div>}
      {!fresh&&<div className="source-note">
        <p>{older?'Windows 助手 2.0 可自动检测模型。请先从托盘退出旧助手，再安装新版。':
          status==='未连接'?'连接 Windows 同步助手后，可查看账号在官方客户端里能选择的模型。':
          status==='等待登录'?'请在电脑上的 '+brand(provider)+' CLI 登录订阅账号。':
          c.at?'最近一次检测未更新，当前可用性待确认。':'尚未收到模型列表。可在 Windows 托盘点「立即检测模型」。'}</p>
        {older?<a className="text-btn" href={latest} target="_blank" rel="noopener noreferrer"><Download size={16}/>下载 Windows 助手 2.0</a>:
          <button className="text-btn" onClick={()=>open({type:'live'})}>同步设置<ChevronRight size={16}/></button>}
      </div>}
      {groups.length>0&&<p className="hint">「新增」标记近 7 天首次检测到的模型，首次同步不标记。不同模型可能共用额度。助手运行时约每 15 分钟检查一次。</p>}
      {absent.length>0&&<details className="model-absent"><summary>连续两次未列出 · {absent.length} 项</summary>
        {absent.map(m=><p key={m.id}>{m.name} <small>自 {shortDate(m.absent,now)}</small></p>)}
      </details>}
      <button className="report-link" onClick={()=>open({type:'news',provider})}>官方模型动态<ChevronRight size={16}/></button>
    </div>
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
