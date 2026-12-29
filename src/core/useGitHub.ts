import {useCallback,useEffect,useRef,useState} from 'react'
import {z} from 'zod'
import {gitResponse,type GitResponse} from './github'
import {privateSync} from './storage'

const cacheKey='quotaflow:github:public:v1'
function cached(){
  try{return gitResponse.parse(JSON.parse(localStorage.getItem(cacheKey)??'null'))}
  catch{return null}
}
function remember(value:GitResponse|null){
  try{
    if(!value?.catalog){localStorage.removeItem(cacheKey);return}
    // A new offline launch must not recover a revoked private repository.
    const projects=value.catalog.projects.filter(p=>!p.private&&!p.board)
    localStorage.setItem(cacheKey,JSON.stringify({...value,catalog:{...value.catalog,projects},
      state:'public',boards:'unknown',installUrl:null,canInstall:false}))
  }catch{/* Storage is optional. */}
}
type Action='refresh'|'register'|'forget'
async function request(action?:Action):Promise<unknown>{
  const res=await fetch(new URL('api/github',document.baseURI),{
    method:action?'POST':'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'X-QuotaFlow':'1','Content-Type':'application/json'},
    body:action?JSON.stringify({action}):undefined,
  })
  if(!res.ok)throw new Error(res.status===401||res.status===403?'请登录私密版的所属账号':res.status===409?'连接状态已改变，请重新检查':'GitHub 同步暂不可用')
  return res.json()
}
export function useGitHub(active:boolean){
  const enabled=privateSync&&active
  const [result,set]=useState<GitResponse|null>(()=>enabled?cached():null)
  const [pending,wait]=useState(enabled)
  const [error,fail]=useState('')
  const [message,note]=useState('')
  const seq=useRef(0),busy=useRef(false),at=useRef(0)
  const refresh=useCallback(async(force=false)=>{
    if(!enabled||busy.current||(!force&&document.hidden))return
    const id=++seq.current
    busy.current=true
    wait(true);fail('');note('')
    at.current=Date.now()
    try{
      const value=gitResponse.parse(await request(force?'refresh':undefined))
      if(seq.current!==id)return
      set(value);remember(value)
      if(force&&!value.warning)note('已检查 GitHub 更新')
    }catch(e){
      if(seq.current!==id)return
      const reason=e instanceof Error&&/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'无法读取 GitHub，稍后重试'
      fail(reason)
      if(reason.startsWith('请登录')){set(null);remember(null)}
    }finally{
      if(seq.current===id){busy.current=false;wait(false)}
    }
  },[enabled])
  useEffect(()=>{
    if(!enabled){set(null);wait(false);return}
    const wake=()=>{if(!document.hidden&&Date.now()-at.current>1500)void refresh()}
    const check=()=>{if(Date.now()-at.current>=300000)wake()}
    void refresh()
    document.addEventListener('visibilitychange',wake)
    window.addEventListener('online',wake)
    window.addEventListener('pageshow',wake)
    const timer=window.setInterval(check,5000)
    return ()=>{
      seq.current++;busy.current=false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',wake)
      window.removeEventListener('online',wake)
      window.removeEventListener('pageshow',wake)
    }
  },[enabled,refresh]) // checks below reschedule transient failures sooner
  useEffect(()=>{
    if(!enabled||pending)return
    const delay=error?60000:result?.warning==='busy'?5000:result?.warning==='partial'?100000:
      result?.warning==='offline'?60000:result?.warning==='rate'?Math.max(5000,result.retryAt-result.now+2000):0
    if(!delay||delay>300000)return
    const timer=window.setTimeout(()=>void refresh(),delay)
    return ()=>window.clearTimeout(timer)
  },[enabled,result,error,pending,refresh])
  useEffect(()=>{
    if(!message)return
    const timer=window.setTimeout(()=>note(''),3500)
    return ()=>window.clearTimeout(timer)
  },[message])
  const register=async()=>{
    if(!enabled)return
    const {state}=z.object({state:z.string().uuid()}).parse(await request('register'))
    location.assign(new URL('github/connect?state='+state,document.baseURI))
  }
  const forget=async()=>{
    if(!enabled)return
    z.object({cleared:z.literal(true)}).parse(await request('forget'))
    ++seq.current;busy.current=false
    set(null);remember(null)
    await refresh()
  }
  return {enabled,result:enabled?result:null,error,pending,message,refresh,register,forget}
}
export type GithubState=ReturnType<typeof useGitHub>
