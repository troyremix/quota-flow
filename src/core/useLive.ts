import {useCallback,useEffect,useRef,useState} from 'react'
import {feedSchema,liveResponse,POKE_GAP,type LiveFeed} from './live'
import {privateSync} from './storage'
import {catalogChange} from './telemetry'
import {newModelsAvailable} from './useBenchmarks'

const key='quotaflow:windows:v1'
const openedKey=key+':opened'
function cached():LiveFeed|null{
  if(!privateSync)return null
  try{return feedSchema.parse(JSON.parse(localStorage.getItem(key)??'null'))}
  catch{return null}
}
function store(feed:LiveFeed|null){
  try{
    if(feed)localStorage.setItem(key,JSON.stringify(feed))
    else{localStorage.removeItem(key);localStorage.removeItem(openedKey)}
  }catch{ /* An online-only session is usable without persistent storage. */ }
}
export function firstConnection(feed:LiveFeed){
  const marker=feed.device+'-'+feed.pairedAt
  try{
    if(localStorage.getItem(openedKey)===marker)return false
    localStorage.setItem(openedKey,marker)
  }catch{}
  return true
}
type Action='wake'|'check'|'probe'|'refresh'|'disconnect'
async function request(action?:'refresh'|'disconnect',device?:string,previous?:LiveFeed|null){
  const response=await fetch(new URL('api/live',document.baseURI),{
    method:action?'POST':'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/json','X-QuotaFlow':'1','X-QuotaFlow-Version':'2',
      ...(!action&&previous?.insights?{'X-QuotaFlow-Sample':[previous.pairedAt,previous.receivedAt,previous.requestedAt].join('-')}:{})},
    body:action?JSON.stringify({action,device}):undefined,
  })
  if(response.status===401||response.status===403)throw Error('请重新登录私密版')
  if(response.status===409)throw Error('电脑连接已改变，请重新检查')
  if(!response.ok)throw Error('暂时无法连接私密版')
  const body=await response.json()
  if(!action&&previous&&body?.unchanged===true&&Number.isSafeInteger(body.serverTime))return {feed:previous,serverTime:body.serverTime as number}
  return liveResponse.parse(body)
}

export function useLive(){
  const [feed,setFeed]=useState(cached)
  const ref=useRef(feed)
  const [status,setStatus]=useState<'checking'|'ready'|'offline'>('checking')
  const [error,setError]=useState('')
  const [offset,setOffset]=useState(0)
  const [pending,wait]=useState(false)
  const [note,setNote]=useState('')
  const last=useRef(0)
  const inFlight=useRef(false)
  const version=useRef(0)
  const until=useRef(0)
  const timed=useRef(0)
  const run=useCallback(async (kind:Action,expected?:string)=>{
    if(!privateSync)return
    const action=kind==='refresh'||kind==='disconnect'?kind:undefined
    if(!action&&inFlight.current)return
    if(action&&(!expected||ref.current?.device!==expected))throw Error('连接已改变，请重试')
    const token=++version.current
    inFlight.current=true
    last.current=Date.now()
    if(action==='refresh'){wait(true);setNote('')}
    const display=(response:Awaited<ReturnType<typeof request>>)=>{
      if(token!==version.current)return
      const {feed:next,serverTime}=response
      const before=ref.current
      if(!next||next.pairedAt!==before?.pairedAt||next.receivedAt!==before?.receivedAt||next.device!==before?.device||next.requestedAt!==before?.requestedAt||!!next.insights!==!!before?.insights){
        store(next)
        setFeed(next)
        ref.current=next
        if(catalogChange(before,next)==='added')newModelsAvailable()
      }
      setStatus('ready');setError('')
      setOffset(serverTime-Date.now())
      const queued=!!next&&next.requestedAt>next.receivedAt&&serverTime-next.requestedAt<42000
      if(!queued){
        if(next&&next.receivedAt!==before?.receivedAt)setNote('')
        if(action==='refresh'&&next?.receivedAt===before?.receivedAt)setNote('已是刚刚读取的额度')
        if(until.current&&next?.receivedAt===before?.receivedAt&&!action)setNote('还没收到新读数，请检查电脑')
        if(!next&&kind==='probe')setNote('暂未发现电脑，请在助手里点「连接这台电脑」。')
        else if(!next&&kind==='disconnect')setNote('')
        until.current=0;wait(false)
      }else{
        until.current=Date.now()+42000-(serverTime-next!.requestedAt)
        wait(true)
      }
    }
    try{
      const response=await request(action,expected,ref.current)
      if(token!==version.current)return
      // Paint the latest available readings before asking Windows for another
      // sample. A slow mobile uplink must not delay the first personal view.
      display(response)
      if(kind==='wake'&&response.feed&&response.serverTime-Math.max(response.feed.receivedAt,response.feed.requestedAt)>=POKE_GAP){
        wait(true)
        try{display(await request('refresh',response.feed.device))}
        catch{if(token===version.current){wait(false);setNote('已显示最近读数，稍后再尝试刷新')}}
      }
    }catch(e){
      if(token!==version.current)return
      until.current=0;wait(false)
      const message=e instanceof Error&&/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'无法连接私密版，请检查登录和网络'
      setStatus('offline');setError(message)
      if(message==='请重新登录私密版'){setFeed(null);ref.current=null;store(null)}
      if(action==='disconnect')throw Error(message)
    }finally{if(token===version.current)inFlight.current=false}
  },[])
  useEffect(()=>{
    if(!privateSync)return
    const wake=()=>{if(!document.hidden)void run('wake')}
    const offline=()=>{setStatus('offline');setError('网络已断开，显示上次保存的读数')}
    const check=()=>{
      if(document.hidden)return
      const delay=until.current?3000:ref.current?15000:20000
      if(Date.now()-last.current>=delay)void run('check')
    }
    document.addEventListener('visibilitychange',wake)
    window.addEventListener('pageshow',wake)
    window.addEventListener('online',wake)
    window.addEventListener('offline',offline)
    wake()
    const id=window.setInterval(check,1500)
    return ()=>{
      document.removeEventListener('visibilitychange',wake)
      window.removeEventListener('pageshow',wake)
      window.removeEventListener('online',wake)
      window.removeEventListener('offline',offline)
      clearInterval(id)
      version.current++;inFlight.current=false
    }
  },[run])
  useEffect(()=>{
    if(!note)return
    timed.current=window.setTimeout(()=>setNote(''),8000)
    return ()=>clearTimeout(timed.current)
  },[note])
  return {feed,offset,status,pending,error,note,
    refresh:()=>void run(feed?'refresh':'check',feed?.device),
    check:()=>void run('probe'),
    disconnect:async (device:string)=>run('disconnect',device)}
}
export type LiveState=ReturnType<typeof useLive>
