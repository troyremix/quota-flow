import {useEffect,useState} from 'react'
import {Bell,ChevronRight} from 'lucide-react'
import {useApp} from '../context'
import {alertPreferences,alertTypes,defaultAlerts,type AlertPreferences,type AlertType} from '../core/alerts'
import {ErrorLine,Select,Sheet} from './kit'

function id(){
  const key='quotaflow:push-device'
  const old=localStorage.getItem(key)
  if(old&&/^[0-9a-f]{32}$/.test(old))return old
  const value=crypto.randomUUID().replaceAll('-','')
  localStorage.setItem(key,value)
  return value
}
function decode(raw:string){
  const str=atob(raw.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(raw.length/4)*4,'='))
  return Uint8Array.from(str,x=>x.charCodeAt(0))
}
async function update(body?:unknown){
  const response=await fetch(new URL('api/push',document.baseURI),{
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    headers:{'X-QuotaFlow':'1','Content-Type':'application/json','X-QuotaFlow-Browser':id()},
    signal:AbortSignal.timeout(12000),cache:'no-store',redirect:'error',
  })
  if(response.status===429)throw Error('请求过于频繁，请稍后再试。')
  if(response.status===410||response.status===404)throw Error('订阅已失效，请重新开启通知。')
  if(!response.ok)throw Error('暂时无法更新通知，请检查登录和网络。')
  return response.json()
}

export function PushSettings(){
  const {open,live}=useApp()
  const [prefs,set]=useState<AlertPreferences>(defaultAlerts)
  const [active,enable]=useState(false)
  const [publicKey,configure]=useState('')
  const [loading,wait]=useState(true)
  const [error,fail]=useState('')
  const [success,note]=useState('')
  const installed=window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone
  const mobile=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
  const install=mobile&&!installed
  const allowed='Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window&&!install
  const [permission,permit]=useState(allowed?Notification.permission:'default')
  useEffect(()=>{
    if(!allowed)return
    update().then(async data=>{
      if(data.preferences){
        set(alertPreferences.parse(data.preferences))
        enable(true)
      }
      if(!/^[a-zA-Z0-9_-]{87}$/.test(data.publicKey??''))throw Error()
      configure(data.publicKey)
    }).catch(()=>fail('当前无法读取通知设置，请稍后重新打开。')).finally(()=>wait(false))
  },[allowed])
  function change(data:Partial<AlertPreferences>){set({...prefs,...data});note('');fail('')}
  async function act(action:'test'|'remove'|'register'){
    if(loading)return
    wait(true);fail('');note('')
    try{
      if(action==='register'){
        if(!alertPreferences.safeParse(prefs).success)throw Error('请选择不同的免打扰起止时间。')
        if(!Object.keys(alertTypes).some(k=>prefs[k as AlertType]))throw Error('请至少选择一种通知。')
        const state=Notification.permission==='granted'?'granted':await Notification.requestPermission()
        permit(state)
        if(state!=='granted')throw Error('未获得系统通知权限。')
        const registration=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('尚未完成安装，请重新打开应用。')),8500))])
        const sub=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({
          userVisibleOnly:true,applicationServerKey:decode(publicKey),
        })
        const {keys}=sub.toJSON()
        await update({action,preferences:prefs,subscription:{endpoint:sub.endpoint,keys}})
        enable(true);note(active?'通知设置已保存':'已为这台设备开启通知')
      }else if(action==='remove'){
        await update({action})
        enable(false)
        const worker=await navigator.serviceWorker.getRegistration().catch(()=>undefined)
        const sub=await worker?.pushManager.getSubscription().catch(()=>null)
        if(sub)await sub.unsubscribe().catch(()=>{})
        note('已关闭这台设备的通知')
      }else{
        await update({action})
        note('测试已提交给推送服务，请查看系统通知。')
      }
    }catch(e){
      fail(e instanceof Error&&/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'操作未完成，请检查通知权限与网络。')
    }finally{wait(false)}
  }
  return <Sheet title="系统通知" subtitle="仅对这台设备生效" foot={allowed&&!!publicKey&&permission!=='denied'?
    <button className="btn primary block" disabled={loading} onClick={()=>act('register')}><Bell size={17}/>{active?'保存设置':'开启通知'}</button>:null}>
    <div className="form-grid">
      {install?<div className="source-note"><p>iOS 和 iPadOS 16.4 或更高版本支持网页推送。请先将私密版添加到主屏幕，再从主屏幕打开并授权。</p>
        <button className="text-btn" onClick={()=>open({type:'install'})}>添加到主屏幕<ChevronRight size={16}/></button></div>:
        !allowed?<p className="hint">此浏览器或系统暂不支持网页推送。</p>:
        permission==='denied'?<p className="hint">系统通知权限已关闭。请在设备的通知设置中允许 QuotaFlow 发送通知。</p>:<>
          <div className="setting-list channels">
            {(Object.keys(alertTypes) as AlertType[]).map(k=><label className="channel" key={k}>
              {alertTypes[k]}<input type="checkbox" role="switch" checked={prefs[k]} disabled={loading} onChange={e=>change({[k]:e.target.checked})}/>
            </label>)}
          </div>
          <div className="setting-list channels">
            <label className="channel">免打扰<input role="switch" type="checkbox" checked={prefs.quiet} disabled={loading} onChange={e=>change({quiet:e.target.checked})}/></label>
            {prefs.quiet&&<div className="channel">{(['from','to'] as const).map(k=><label key={k}>{k==='from'?'从':'至'}
              <Select aria-label={k==='from'?'免打扰开始':'免打扰结束'} value={prefs[k]} disabled={loading} onChange={e=>change({[k]:Number(e.target.value)})}>
                {Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}
              </Select></label>)}</div>}
          </div>
          {prefs.quiet&&<p className="hint">按 {prefs.zone} 时间。静默时段内的自动通知不会补发。{prefs.zone!==defaultAlerts().zone&&<button className="text-btn" onClick={()=>change({zone:defaultAlerts().zone})}>使用当前时区</button>}</p>}
          <p className="hint">通知由 Windows 助手的新读数触发。电脑离线、读取失败或手动记账时不会发送。锁屏可能显示模型名和额度。</p>
          {!live.feed&&<button className="text-btn" onClick={()=>open({type:'live'})}>连接 Windows 助手<ChevronRight size={16}/></button>}
          {active&&<button className="btn secondary block" disabled={loading} onClick={()=>act('test')}>发送测试通知</button>}
        </>}
      {active&&<button className="text-btn danger" disabled={loading} onClick={()=>act('remove')}>关闭这台设备的通知</button>}
      {success&&<p role="status" className="hint">{success}</p>}
      <ErrorLine text={error}/>
    </div>
  </Sheet>
}
