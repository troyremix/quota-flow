import {useId,useState} from 'react'
import {ArrowUpRight,Check,ChevronRight,CircleAlert,Copy,Download,Monitor,MonitorCheck,RefreshCw,ShieldCheck,Unplug} from 'lucide-react'
import {useApp} from '../context'
import {currencies,digit,livePercent,round,type PlanInfo} from '../core/schema'
import {countdown,dateStamp,elapsed,shortDate} from '../core/quota'
import {groupName,isExpired,isRecent,isResetEstimate,liveError,LIFETIME,providerName,providersLive,slotKey,windowName,type LiveWindow,type LiveProvider} from '../core/live'
import {privateSync} from '../core/storage'
import {savePlan,type LiveLink} from '../core/projection'
import {Bar,Confirm,Logo,SaveFooter,Select,Sheet} from './kit'
import {ModelsRow} from './Models'
import {NumberBox} from './Inputs'

const download='https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlow-Windows-x64.zip'
const setupDownload='https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlowSetup.exe'
const docs={codex:'https://developers.openai.com/codex/cli/',gemini:'https://antigravity.google/docs/getting-started?tab=cli#setup'}
const label=(p:LiveProvider)=>p==='codex'?'Codex CLI':'Antigravity CLI'
const amount=(w:LiveWindow,precise:boolean)=>w.left!==null?livePercent(w.left,precise):w.amount!==null?digit(w.amount)+' 次':'—'

export function RefreshButton({full=false}:{full?:boolean}){
  const {live}=useApp()
  return <button className={'btn '+(full?'primary':'secondary update')} disabled={live.pending} onClick={live.refresh}>
    <RefreshCw size={17} className={live.pending?'rotating':''}/>{live.pending?'刷新中…':'刷新额度'}
  </button>
}

function FeedStatus(){
  const {live:{feed,status,error,note,pending},now}=useApp()
  if(!feed)return null
  const stale=feed.receivedAt&&now-feed.receivedAt>LIFETIME
  const warning=providersLive.some(p=>feed[p]&&feed[p].status!=='ok')
  const failed=providersLive.every(p=>feed[p]&&feed[p].status!=='ok')
  const last=feed.receivedAt?elapsed(feed.receivedAt,now):''
  const message=error||note||(pending?'已请求电脑刷新':status==='checking'?'正在检查连接':!feed.receivedAt?'等待电脑首次读取':
    stale?'电脑未更新 · '+last:failed?'读取失败 · '+last:warning?'部分读取失败 · '+last:'Windows 已连接 · '+last+'更新')
  return <span className={'feed-status'+(stale||warning||error?' notice':'')} role="status">
    <i/>{message}
  </span>
}

export function LiveStrip(){
  const {live,space,open,select}=useApp()
  if(!live.feed)return <button className="setup-invite" onClick={()=>open({type:'live'})}>
    <span className="setup-device"><Monitor size={21}/></span>
    <span><strong>连接 Windows 自动同步</strong><small>读取 Codex 和 Google AI 的剩余额度与重置时间</small></span>
    <ChevronRight size={17}/>
  </button>
  if(space==='demo')return <button className="setup-invite" onClick={()=>select('personal')}>
    <MonitorCheck size={22}/><span><strong>查看我的实际额度</strong><small>已连接 Windows，此处为示例数据</small></span><ChevronRight size={17}/>
  </button>
  return <button className="feed-strip" onClick={()=>open({type:'live'})} aria-label="自动同步设置">
    <FeedStatus/><ChevronRight size={14}/>
  </button>
}

function stateOf(link:LiveLink,now:number,online:boolean){
  const s=link.snapshot
  if(!online)return '上次读数'
  if(!s)return '等待读取'
  if(s.status!=='ok')return liveError[s.status]
  if(!isRecent(s,now))return '读数已过期'
  if(link.main?.windows.some(w=>isExpired(w,now)))return '等待重置确认'
  if(link.main?.blocked)return '普通用量暂不可用'
  if(!link.main?.available)return '主额度已用尽'
  return '自动同步'
}

function Lane({w,provider,at,valid,detail=false}:{w:LiveWindow;provider:LiveProvider;at:number;valid:boolean;detail?:boolean}){
  const {now}=useApp()
  const expired=isExpired(w,now)
  const urgent=valid&&w.left!==null&&w.left<=15
  const color=!valid?'var(--muted)':urgent?'var(--danger)':provider==='codex'?'var(--codex)':'var(--gemini)'
  const estimated=isResetEstimate(w,at)
  const reset=w.next===null?'未提供重置时间':expired?'等待新读数':
    estimated?'预计 '+shortDate(w.next,now):shortDate(w.next,now)+' 重置'
  if(!detail)return <span className={'live-lane quota-window'+(valid?'':' previous')}>
    <span className="lane-label">{windowName(w)}{valid?'剩余':'上次剩余'} </span>
    <strong className={urgent?'red':''}>{amount(w,false)}</strong>
    {w.left!==null&&<Bar value={w.left} color={color} label={windowName(w)+' 剩余'}/>}
    <span className="lane-reset">
      <span>{w.left!==null?'已用 '+livePercent(round(100-w.left)):'仅提供次数'}</span>
      <span title={reset}>{reset.replace(/^(预计 )?\d{4}\//,'$1')}</span>
    </span>
  </span>
  return <span className={'live-lane'+(valid?'':' previous')}>
    <span className="lane-label"><b>{windowName(w)}</b></span>
    <span className="lane-number"><span>{valid?'剩余':'上次剩余'} </span><strong className={urgent?'red':''}>{amount(w,detail)}</strong></span>
    {w.left!==null?<Bar value={w.left} color={color} label={windowName(w)+' 剩余'}/>:<small>平台仅提供次数</small>}
    <span className="lane-reset">{w.left!==null&&<span>已用 {livePercent(round(100-w.left),detail)}<i> · </i></span>}<span>{reset}</span></span>
    {detail&&w.left!==null&&w.amount!==null&&<small>另有剩余计数 {digit(w.amount)}</small>}
  </span>
}

export function LiveCards({links}:{links:LiveLink[]}){
  const {live,open,now}=useApp()
  const id=useId()
  if(!links.length)return null
  return <section className="live-cards" aria-label="自动同步的订阅">
    {links.map(link=>{
      const {sub,main,provider,snapshot}=link
      const valid=!!main?.valid
      const display=stateOf(link,now,live.status==='ready')
      return <article className={'live-card card live-'+provider} key={provider}>
        <button className="live-open" onClick={()=>open({type:'detail',id:sub.id})}
        aria-label={sub.name+' 自动额度详情'} aria-describedby={id+provider}>
        <span className="live-card-head">
          <Logo provider={provider==='gemini'?'antigravity':provider} size={40}/>
          <span><strong>{provider==='gemini'&&sub.name==='Google AI'?'Antigravity':sub.name}</strong><small>{provider==='gemini'&&sub.plan==='Antigravity'?'Google AI':sub.plan||(provider==='gemini'?'Google AI':'ChatGPT')}{main?' · '+(main.id==='codex'?'主额度':groupName(main.id)+' 额度'):''}</small>
            {display!=='自动同步'&&<span className="live-tag">{display}</span>}
          </span>
          <ChevronRight size={17}/>
        </span>
        {main?<span id={id+provider} className="live-lanes">
          {main.windows.map(w=><Lane key={slotKey(w)} w={w} at={snapshot?.at??0} valid={valid} provider={provider}/>)}
        </span>:<span id={id+provider} className="no-reading">{snapshot?'点此检查 '+label(provider)+' 的安装和登录状态。':'等待电脑返回首次读数…'}</span>}
        {snapshot?.at&&!valid?<span className="last-known">上次成功读取于 {shortDate(snapshot.at,now)}。</span>:null}
        </button>
        <ModelsRow provider={provider} preview/>
      </article>
    })}
  </section>
}

export function LiveDetail({link}:{link:LiveLink}){
  const {live,now,open,go,data}=useApp()
  const {snapshot:s,provider,groups,sub,count,main}=link
  const sessions=data.sessions.filter(x=>x.subId===sub.id)
  const status=stateOf(link,now,live.status==='ready')
  const ordered=main?[main,...groups.filter(g=>g!==main)]:[]
  const events=live.feed?.events.filter(e=>e.provider===provider).slice(0,8)??[]
  return <Sheet title={sub.name} subtitle={(provider==='gemini'?'Antigravity':'ChatGPT')+' · 自动读取'}
    foot={<div className="btn-row"><button className="btn secondary" onClick={()=>open({type:'session',subId:sub.id})}>记录会话</button><RefreshButton full/></div>}>
    <div className="form-grid">
      <div className="form-between"><div><strong>{status}</strong><div className="hint">{s?.at?'上次成功 '+dateStamp(s.at):'暂无成功读数'}</div></div>
        <button className="text-btn" onClick={()=>open({type:'live'})}>同步设置<ChevronRight size={15}/></button></div>
      {live.note&&<p className="hint" role="status">{live.note}</p>}
      {!main?.valid&&<div className="live-warning"><CircleAlert size={18}/><span>{live.error||(!s?'电脑尚未返回结果。':s.status!=='ok'?'请在 Windows 同步助手点「检测修复」，检查 '+label(provider)+'。':isRecent(s,now)?'原定重置时间已到，等待平台返回新读数。':'请确认电脑处于唤醒状态，且同步助手正在运行。')} 旧读数不参与计算。</span></div>}
      {s?.windows.some(w=>isResetEstimate(w,s.at))&&<p className="hint">Gemini 满额时，预计重置时间可能随查询向后移动。预计时间不加入重置日程，时间推移本身也不计为重置。</p>}
      {ordered.map((g,index)=><section className="field-card live-detail" key={g.id}>
        <div className="form-between"><h3>{groupName(g.id)}</h3><small>{index===0?'首页显示':'独立额度'}</small></div>
        {g.windows.map(w=>{
          const timing=!g.valid?'等待更新':isResetEstimate(w,s?.at??0)?'满额 · 时间未固定':
            w.next?countdown(w.next,now)+'后重置':'无倒计时'
          return <div className="detail-lane" key={slotKey(w)}>
            <Lane w={w} provider={provider} at={s?.at??0} valid={g.valid} detail/>
            <div className="lane-other"><small>{timing}</small><small>已重置 {w.resets} 次</small></div>
          </div>
        })}
      </section>)}
      <div className="detail-links">
        <ModelsRow provider={provider}/>
        <button className="report-link" onClick={()=>open({type:'report',id:sub.id})}>用量报告<ChevronRight size={16}/></button>
      </div>
      {!!groups.length&&<div className="form-between"><span>连接以来观测到的重置</span><strong>{count} 次</strong></div>}
      {s?.resetCredits!=null&&<div className="form-between"><span>{main?.valid?'可用':'上次可用'}重置券</span><strong>{s.resetCredits} 张</strong></div>}
      {events.length>0&&<div className="change-log">{events.map(e=>{
        const w=s?.windows.find(w=>slotKey(w)===slotKey(e))
        return <div key={slotKey(e)+e.at}><span>{groupName(e.group)} · {w?windowName(w):'额度'}{e.before!==null?' · 上次剩余 '+digit(e.before)+'%':''}</span><small>{dateStamp(e.at)}</small></div>
      })}</div>}
      <p className="hint">同组额度同时生效。不同模型组分别显示。只统计已观测到的新周期，离线期间可能漏计。{link.source?'原来的手动读数保留在备份中，断开后恢复显示。':''}</p>
      <div className="form-between"><span>{sub.plan||'订阅费用'}{sub.price!==null?' · '+digit(sub.price)+' '+sub.currency+' / '+(sub.billing==='month'?'月':'年'):''}</span>
        <button className="text-btn" onClick={()=>open({type:'livePlan',id:sub.id})}>套餐与费用<ChevronRight size={16}/></button></div>
      <button className="text-btn" onClick={()=>go('sessions',{subId:sub.id})}>相关会话 · {sessions.length} 次<ChevronRight size={16}/></button>
    </div>
  </Sheet>
}

export function LiveSetup(){
  const {live,now,close,space,select,notify,stats,open}=useApp()
  const {feed}=live
  const [confirm,ask]=useState('')
  const [copied,copy]=useState(false)
  const [copyError,failed]=useState(false)
  if(!privateSync)return <Sheet title="自动同步"><div className="form-grid">
    <div className="prose">
      <h3>在私密版连接 Windows</h3>
      <p>GitHub Pages 版仅在本机保存数据。请在私密版登录同一账号，打开「设置 → 自动同步」，连接你的 Windows 电脑。</p>
      <p>连接后可以在 iPhone、iPad 或电脑上查看 Codex 和 Google AI（Antigravity）的订阅额度。</p>
    </div>
  </div></Sheet>
  if(confirm)return <Confirm title="断开这台电脑？" yes="断开并清除" cancel={()=>ask('')}
    onConfirm={async()=>{await live.disconnect(confirm);close();notify('已断开电脑，自动读数已清除')}}>
    将清除自动读数、重置统计、模型记录和未编辑的自动会话。手动记录与项目保留。若要重新同步，需要在电脑上再次确认连接。
  </Confirm>
  const onCopy=async()=>{
    try{await navigator.clipboard.writeText(location.origin);copy(true);failed(false)}
    catch{failed(true)}
  }
  return <Sheet title="自动同步" subtitle="Codex 与 Google AI · Windows" foot={feed?<div className="btn-row">
    {space==='demo'?<button className="btn secondary" onClick={()=>select('personal')}>我的空间</button>:
      <button className="btn secondary" onClick={close}>完成</button>}<RefreshButton full/></div>:
      <button className="btn primary block" onClick={live.check}><RefreshCw size={17}/>检查连接</button>}>
    <div className="form-grid live-setup">
      {feed?<><div className="field-card">
        <div className="form-between"><h3>我的电脑</h3><small>{dateStamp(feed.pairedAt)} 连接</small></div>
        <FeedStatus/>
        {providersLive.map(provider=>{
          const s=feed[provider]
          return <div key={provider} className="feed-line"><Logo provider={provider} size={36}/>
            <span><strong>{providerName(provider)}</strong><small>{!s?'等待首次读取':s.status!=='ok'?liveError[s.status]:
              !isRecent(s,now)||live.status!=='ready'?'上次成功 '+dateStamp(s.at):'已读取 '+s.windows.length+' 项额度 · '+elapsed(s.at,now)}</small></span>
            {s?.status==='ok'&&isRecent(s,now)&&live.status==='ready'?<Check className="green" size={18}/>:<CircleAlert size={18}/>}
          </div>
        })}
      </div>
      {feed.insights?.assistant===2?<section className="field-card">
        <div className="form-between"><h3>Windows 助手 2.0</h3><small>模型约 15 分钟更新</small></div>
        {space==='personal'&&providersLive.map(p=><ModelsRow key={p} provider={p}/>)}
        <p className="hint">{feed.insights.auto?'自动记录会话已开启 · 仅记录匿名编号和最后活动时间。':'自动记录会话未开启，可在 Windows 托盘菜单中启用。'}</p>
      </section>:!!feed.receivedAt&&<div className="source-note"><p>新版支持自动检测模型。先从 Windows 托盘退出旧助手，再安装 2.0。已有配对会保留。</p>
        <a className="text-btn" href={setupDownload} target="_blank" rel="noopener noreferrer"><Download size={16}/>下载 Windows 助手 2.0</a></div>}
      {providersLive.some(p=>feed[p]&&feed[p].status!=='ok')&&<div className="field-card">
        <h3>在 Windows 上修复</h3>
        <p className="hint">在助手底部点「检测修复」。如果旧版没有这个按钮，请先从系统托盘退出旧助手，再打开新版安装程序。已有配对会保留。</p>
        <a className="btn subtle block" href={setupDownload} target="_blank" rel="noopener noreferrer"><Download size={16}/>下载 Windows 修复版</a>
        <p className="hint">按提示登录对应平台。助手只在本机补齐所需工具，不用重新输入私密版地址。</p>
      </div>}
      <p className="hint">电脑清醒且助手运行时约每分钟查询一次。超过 3 分钟或查询失败的读数会标为过期。按「刷新额度」可请求电脑提前查询。</p>
      </>:<>
        <div className="feed-intro"><Monitor size={25}/><div><strong>只需在 Windows 连接一次</strong><p>以后用手机打开这个私密版，就能看到电脑自动读取的额度。</p></div></div>
        {live.status==='offline'&&<p className="live-warning">{live.error}</p>}
      </>}
      {!feed&&live.note&&<p role="status" className="hint">{live.note}</p>}
      <details open={!feed||providersLive.some(p=>feed[p]&&feed[p].status!=='ok')} className="connection-guide">
        <summary>{feed?'排查问题或更换电脑':'首次连接步骤'}</summary>
        <ol>
          <li><h3>登录官方客户端</h3><p>在 Windows 上确认两个工具可用。已经用订阅账号登录时可以跳过登录命令。</p>
            {providersLive.map(p=><div className="command-link" key={p}>
              <a href={docs[p]} target="_blank" rel="noopener noreferrer">{label(p)} <ArrowUpRight size={14}/></a>
              <code>{p==='codex'?'codex':'agy'} login</code></div>)}
            <p>Google AI 使用个人 Google 账号和支持 <code>agy usage --json</code> 的新版 CLI。API 密钥无法读取订阅额度。</p>
          </li>
          <li><h3>安装同步助手</h3>
            <a className="btn subtle block" href={setupDownload} target="_blank" rel="noopener noreferrer"><Download size={17}/>一键安装与检测</a>
            <p>运行 <code>QuotaFlowSetup.exe</code>。首次安装可自动检测并补齐所需的官方命令行工具，也可使用下方的便携版。</p>
            <a className="btn subtle block" href={download} target="_blank" rel="noopener noreferrer"><Download size={17}/>下载 Windows x64 助手</a>
            <p>将整个 ZIP 解压到固定目录，双击 <code>QuotaFlowSync.exe</code>。无需管理员权限。</p>
          </li>
          <li><h3>粘贴私密版地址</h3>
            <div className="site-copy"><input aria-label="私密版地址" readOnly value={location.origin} onFocus={e=>e.currentTarget.select()}/>
              <button className="btn subtle sm" onClick={onCopy}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?'已复制':'复制'}</button></div>
            {copyError&&<p>请长按或选中上方网址复制。</p>}
            <p>在助手里用同一 ChatGPT 账号登录私密版，点「连接这台电脑」。如果内嵌登录受限，可用「浏览器连接」并保持该标签页打开。</p>
          </li>
        </ol>
      </details>
      <div className="privacy-tip"><ShieldCheck size={18}/><p>助手上传额度、重置时间、模型列表和同步状态。自动会话默认关闭，开启后仅额外上传匿名编号和最后活动时间。登录由官方客户端处理。不要粘贴密码、Cookie 或 API 密钥。</p></div>
      {feed&&stats.manual.some(v=>!v.sub.paused)&&space==='personal'&&<button className="text-btn" onClick={()=>open({type:'editUsage'})}>更新其他手动订阅<ChevronRight size={17}/></button>}
      {feed&&<button className="text-btn danger" onClick={()=>ask(feed.device)}><Unplug size={17}/>断开电脑</button>}
    </div>
  </Sheet>
}

export function Welcome(){
  const {live,open,select}=useApp()
  const connect=()=>open({type:'live'})
  return <div className="first-run">
    <section className="welcome-hero">
      <div className="welcome-mark" aria-hidden><Logo provider="codex" size={54}/><Logo provider="gemini" size={54}/></div>
      <h2>两份订阅，一眼看清。</h2>
      <p>连接 Windows 后，手机上就能查看最新的剩余额度和重置时间。</p>
      <button className="btn primary setup-invite" onClick={connect}><Monitor size={18}/>连接 Windows</button>
    </section>
    <section className="card welcome-services">
      <div className="card-title"><h2>支持自动同步</h2></div>
      {providersLive.map(p=><button key={p} onClick={connect} className="feed-line">
        <Logo provider={p} size={42}/><span><strong>{providerName(p)}</strong>
          <small>{p==='codex'?'ChatGPT 订阅 · Codex CLI':'Antigravity · Gemini 等模型组'}</small></span>
        <ChevronRight size={17}/></button>)}
      <p className="hint">自动读取剩余额度、已用比例和重置时间。连接前不会显示示例读数。</p>
    </section>
    <section className="welcome-how card">
      <h2>首次使用</h2>
      <ol>
        <li>在 Windows 上登录 Codex 和 Antigravity 的官方客户端。</li>
        <li>点击「连接 Windows」，下载并打开同步助手，用同一账号登录私密版。</li>
        <li>确认连接这台电脑，手机会自动显示读数。</li>
      </ol>
      <button className="text-btn" onClick={()=>open({type:'install'})}>将 QuotaFlow 添加到主屏幕<ChevronRight size={16}/></button>
    </section>
    <div className="welcome-extra">
      {live.status==='offline'&&<p className="live-warning">{live.error}</p>}
      {live.note&&<p role="status" className="hint">{live.note}</p>}
      <button className="text-btn" onClick={live.check}><RefreshCw size={15}/>检查已有连接</button>
      <button className="text-btn" onClick={()=>select('demo')}>浏览示例空间<ChevronRight size={15}/></button>
    </div>
  </div>
}

export function LivePlan({link}:{link:LiveLink}){
  const {base,save}=useApp()
  const [form,set]=useState<PlanInfo>(()=>{
    const {name,plan,price,currency,billing}=link.sub
    return {name,plan,price,currency,billing}
  })
  const submit=async()=>{
    if(!form.name.trim())throw Error('请填写订阅名称')
    await save(savePlan(base,link,form),'套餐资料已保存')
  }
  return <Sheet title="套餐与费用" back subtitle={providerName(link.provider)+' · 额度仍由电脑自动读取'}
    foot={<SaveFooter onSave={submit} label="保存资料"/>}>
    <div className="form-grid">
      <label>订阅名称<input maxLength={64} value={form.name} onChange={e=>set({...form,name:e.target.value})}/></label>
      <label>套餐名称<input maxLength={64} value={form.plan} placeholder="选填" onChange={e=>set({...form,plan:e.target.value})}/></label>
      <div className="form-grid"><h3>订阅费用 <small>选填</small></h3>
        <div className="trio">
          <NumberBox label="订阅费用" value={form.price} max={1e8} onChange={price=>set({...form,price})} placeholder="金额"/>
          <Select aria-label="币种" value={form.currency} onChange={e=>set({...form,currency:e.target.value as PlanInfo['currency']})}>{currencies.map(c=><option key={c}>{c}</option>)}</Select>
          <Select aria-label="计费周期" value={form.billing} onChange={e=>set({...form,billing:e.target.value as PlanInfo['billing']})}><option value="month">每月</option><option value="year">每年</option></Select>
        </div>
      </div>
      <p className="hint">用于统计订阅费用，不会读取账单或修改平台上的套餐。</p>
    </div>
  </Sheet>
}
