import {groupName,liveError,providersLive,SYNC_MS,windowName} from '../src/core/liveLabels'
import type {Extra} from '../src/core/telemetry'
import {modelGroups} from '../src/core/telemetry'
import type {LiveFeed,QuotaReport,Snapshot} from '../src/core/live'

type BridgeEvent={type:'resample'}|{type:'tick';device:string;force?:boolean}|{type:'result';device:string;report:QuotaReport;extra?:Extra}
type WebView={postMessage:(payload:string)=>void;addEventListener:(type:string,cb:(event:{data:BridgeEvent})=>void)=>void}
const native=(window as Window & {chrome?:{webview?:WebView}}).chrome?.webview
const button=(id:string)=>document.getElementById(id) as HTMLButtonElement
const text=(id:string,value:string)=>{document.getElementById(id)!.textContent=value}
const pair=button('pair'),sync=button('sync'),stop=button('stop')

let device='',remote:string|null=null,receivedAt=-1,checked=false,inflight=false,readingAt=0,attempt=0
let fallback=''
const fmt=(n:number)=>new Date(n).toLocaleTimeString('zh-CN',{hour12:false})
const valid=(value:string)=>/^[a-f0-9]{32}$/.test(value)
type Watch={device:string|null;receivedAt:number;requestedAt:number;serverTime:number}
type SnapshotReply={feed:LiveFeed|null;serverTime:number}
type Upload={action:'push';device:string;report:QuotaReport;extra?:Extra}
type Pairing={action:'pair';device:string;previous:string|null}|{action:'disconnect';device:string}
function api(body:undefined,watch:true):Promise<Watch>
function api(body:Upload):Promise<{ok:true;receivedAt:number}>
function api(body?:Pairing):Promise<SnapshotReply>
async function api(body?:Pairing|Upload,watch=false):Promise<Watch|SnapshotReply|{ok:true;receivedAt:number}>{
  const res=await fetch('/api/live'+(watch?'?watch=1':''),{
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error',cache:'no-store',
    headers:{'X-QuotaFlow':'1','X-QuotaFlow-Version':'2','Content-Type':'application/json'},signal:AbortSignal.timeout(13000)
  })
  if(!res.ok){
    if((res.status===413||res.status===400)&&body?.action==='push'&&body.extra){
      // An unrecognized optional field must not interrupt quota collection.
      return api({...body,extra:undefined})
    }
    if(res.status===401||res.status===403)throw Error('登录已失效，请在助手中点「重新登录」。')
    if(res.status===409)throw Error('配对已改变，请确认当前连接。')
    throw Error('未能同步到私密版，请检查网络或重新登录。')
  }
  return res.json()
}
function renderWindows(id:string,snapshot:Snapshot){
  const list=document.getElementById(id)!
  list.replaceChildren()
  for(const id of new Set(snapshot.windows.map(w=>w.group))){
    const row=document.createElement('div')
    row.className='usage'
    if(id!=='codex'||snapshot.windows.some(w=>w.group!=='codex')){
      const title=document.createElement('span')
      title.textContent=groupName(id)
      row.append(title)
    }
    const items=document.createElement('div')
    const group=snapshot.windows.filter(w=>w.group===id).sort((a,b)=>(a.minutes??Infinity)-(b.minutes??Infinity))
    for(const w of group){
      const entry=document.createElement('span')
      const balance=document.createElement('b')
      balance.textContent='剩 '+(w.left===null?w.amount+' 次':w.left+'%')
      entry.append(windowName(w),balance)
      items.append(entry)
    }
    row.append(items)
    list.append(row)
  }
}
function render(feed:LiveFeed|null){
  remote=feed?.device??null
  receivedAt=feed?.receivedAt||0
  const connected=remote===device
  checked=true
  pair.hidden=connected;sync.hidden=stop.hidden=!connected
  pair.textContent=remote?'改用这台电脑':'连接这台电脑'
  text('title',connected?'已连接到我的空间':remote?'另一台电脑已连接':'准备连接')
  text('hint',connected?'约每分钟自动读取一次。手机打开私密版即可查看。':
    remote?'更换来源将清除自动额度、模型历史和未编辑的自动会话，保留手动记录。':'确认本机两个官方客户端已登录，再点下方按钮。请只连接自己的电脑。')
  const info=connected?feed?.insights:null
  text('version',!connected?'Windows 同步助手':info?.assistant===2?'同步助手 2.0':'Windows 同步助手')
  text('activity',!connected?'':info?.assistant===2?info.auto?'自动记录会话已开启 · 仅同步匿名编号和最后活动时间':'右键托盘图标可开启「自动记录会话」':'升级至 2.0 后可自动检测模型。')
  for(const p of providersLive){
    const s=connected?feed?.[p]:null
    const badge=button(p+'-badge')
    badge.textContent=!s?'等待连接':s.status==='ok'?'已同步 '+fmt(s.at):'需要检查'
    badge.className=!s?'':s.status==='ok'?'good':'bad'
    const cmd=p==='codex'?'codex login':'agy login'
    const fix=s?.status==='login'||s?.status==='account'?'在「检测修复」中选择官方登录，或运行 '+cmd+'。':
      s?.status==='network'?'检查此电脑的网络与代理，恢复后会自动重试。':
      s?.status==='busy'||s?.status==='timeout'?'助手会自动重试。':s?.status==='config'?'请在官方客户端检查本机配置。':
      '在助手底部点「检测修复」。如果看不到按钮，请先更新助手。'
    const holder=document.getElementById(p+'-models')!
    holder.replaceChildren()
    if(s?.status==='ok'){
      renderWindows(p+'-text',s)
      if(info?.assistant===2){
        const catalog=info[p]
        const models=modelGroups(p,catalog,Date.now())
        const summary=document.createElement('summary')
        const fresh=catalog.state==='ok'&&Date.now()-catalog.at<=30*60000&&Date.now()-s.at<180000
        summary.textContent=(fresh?'可选模型':'上次可选模型')+' · '+models.length+' 款 · '+fmt(catalog.at)
        if(models.length){
          holder.append(summary)
          for(const m of models){
            const row=document.createElement('p')
            row.textContent=m.title+(m.added&&fresh?' · 新增':'')
            holder.append(row)
          }
        }else holder.textContent=catalog.state==='unknown'?'等待模型列表':'未能读取模型列表，稍后重试'
      }
    }
    else text(p+'-text',!s?(p==='codex'?'Codex CLI · ChatGPT 订阅':'Antigravity CLI · Google 账号'):
      (liveError[s.status]||'需要检查')+'。'+fix)
  }
}
async function refresh(){
  const {feed}=await api()
  render(feed)
}
function warning(e:unknown){
  checked=false
  text('warning',e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message)?e.message:'连接中断，正在重试。若持续无法连接，请重新登录。')
}
async function collect(){
  const now=Date.now()
  if(!checked||!device||device!==remote||readingAt||now-attempt<14000)return
  attempt=readingAt=now
  sync.disabled=true;sync.textContent='正在查询…'
  try{
    if(fallback){
      const result=await local('collect')
      await onMessage(result)
    }else if(native)native.postMessage('collect')
  }catch(e){readingAt=0;warning(e)}
}
async function tick(){
  if(inflight)return
  if(readingAt&&Date.now()-readingAt>50000){readingAt=0;sync.textContent='重试';sync.disabled=false}
  if(readingAt)return
  inflight=true
  let due=false
  try{
    const state=await api(undefined,true)
    if(!checked||state.device!==remote||state.receivedAt!==receivedAt)await refresh()
    if(remote===device){
      due=state.serverTime-state.receivedAt>=SYNC_MS-1000||state.requestedAt>state.receivedAt
      if(Date.now()-attempt>=14000){sync.disabled=false;sync.textContent='立即同步'}
    }
    text('warning','')
  }catch(e){warning(e)}
  finally{inflight=false}
  if(due)await collect()
}
async function onMessage(message:BridgeEvent){
  if(message?.type==='resample'){
    if(native&&checked&&remote===device&&!readingAt){attempt=0;await collect()}
    return
  }
  if(!valid(message?.device))return
  if(message.type==='tick'){
    device=message.device
    if(fallback&&message.force&&!readingAt){attempt=0;await collect()}
    await tick()
  }else if(message.type==='result'&&readingAt&&device===message.device&&device===remote){
    try{
      await api({action:'push',device,report:message.report,extra:message.extra})
      await refresh()
      text('warning','')
      sync.textContent='同步完成'
    }catch(e){warning(e)}
    finally{readingAt=0}
  }
}
async function change(connect:boolean){
  if(inflight||!device)return
  if((!connect||remote)&&!confirm(connect?'确认更换正在同步的电脑？':'确认断开并清除自动额度、模型历史和未编辑的自动会话？'))return
  inflight=true;pair.disabled=stop.disabled=true
  try{
    const {feed}=await api(connect?{action:'pair',device,previous:remote}:{action:'disconnect',device})
    render(feed)
    if(connect)await collect()
    else{readingAt=0;attempt=0}
  }catch(e){warning(e)}
  finally{inflight=false;pair.disabled=stop.disabled=false}
}
pair.onclick=()=>void change(true)
stop.onclick=()=>void change(false)
sync.onclick=()=>void collect()

// The optional browser route works when an identity provider blocks embedded
// sign-in. Its temporary nonce is supplied by the running Windows app only.
async function local(task:'hello'|'collect'):Promise<BridgeEvent>{
  const [port,nonce]=fallback.split('.')
  const res=await fetch('http://127.0.0.1:'+port+'/'+task,{
    headers:{'X-QuotaFlow-Local':nonce},cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(40000)
  })
  if(!res.ok)throw Error('请回到 Windows 助手重新打开浏览器连接。')
  return res.json()
}
async function start(){
  if(native){
    native.addEventListener('message',e=>void onMessage(e.data))
    native.postMessage('ready')
    return
  }
  const link=location.hash.slice(1)
  if(/^[0-9]{4,5}\.[0-9a-f]{32}$/.test(link)){
    history.replaceState(null,'',location.pathname)
    fallback=link
    const hello=async()=>{
      try{await onMessage(await local('hello'))}
      catch{text('warning','请保持 Windows 助手运行，允许浏览器连接本机网络。若助手已重启，请从助手重新打开。')}
    }
    setInterval(()=>void hello(),10000)
    await hello()
    return
  }
  text('title','请从 Windows 助手连接')
  text('hint','如果刚完成登录，请回到同步助手，再点一次「浏览器连接」。')
}
void start()
