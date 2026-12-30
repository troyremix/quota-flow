import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Bell, Check, ChevronDown, CreditCard, FileUp, FolderKanban, LayoutGrid, MessageSquareText, Plus, RefreshCw, Settings, UserRound, WifiOff} from 'lucide-react'
import {AppContext, type Controller, type Modal, type Page, type Route, useApp} from './context'
import {dayName, reconcile} from './core/quota'
import {dashboardStats,projectFeed,withoutReadings} from './core/projection'
import {firstConnection,useLive} from './core/useLive'
import {LIFETIME} from './core/live'
import {useGitHub} from './core/useGitHub'
import {projectGithub,withoutGithub} from './core/github'
import {LiveStrip,RefreshButton} from './components/Live'
import {dataSchema} from './core/schema'
import {privateSync, SizeLimitError, readBook, selectSpace, storeDoc, syncDoc, type Book, type Space} from './core/storage'
import {Home} from './components/Home'
import {Subscriptions, Projects, Sessions} from './components/Pages'
import {Modals} from './components/Modals'

const pages=[
  {id:'home',title:'额度总览',nav:'总览',icon:LayoutGrid},
  {id:'subscriptions',title:'我的订阅',nav:'订阅',icon:CreditCard},
  {id:'projects',title:'我的项目',nav:'项目',icon:FolderKanban},
  {id:'sessions',title:'会话历史',nav:'会话',icon:MessageSquareText},
] as const

function currentRoute():Route{
  const [page,filter,id]=location.hash.slice(1).split('/')
  if(!pages.some(x=>x.id===page)) return {page:'home'}
  return {page:page as Page,projectId:filter==='project'?id:undefined,subId:filter==='sub'?id:undefined}
}

function Navigation(){
  const {go,route,open,space,stats,status}=useApp()
  const nav=pages.map(({id,icon:Icon,nav})=><button key={id} onClick={()=>go(id)}
    aria-current={route.page===id?'page':undefined} className={'nav-item'+(route.page===id?' active':'')}>
    <Icon size={19} strokeWidth={1.9}/><span>{nav}</span>
  </button>)
  const alert=status==='conflict'||status==='offline'||status==='large'
  return <>
    <header className="topbar"><div className="frame topbar-in">
      <button className="brand" aria-label="QuotaFlow 首页" onClick={()=>go('home')}>
        <img alt="" src="./icons/quota.svg"/><span>QuotaFlow</span>
      </button>
      <nav className="desktop-nav" aria-label="主导航">{nav}</nav>
      <div className="head-tools">
        <button className="icon-btn bell" onClick={()=>open({type:'notifications'})} title="额度提醒" aria-label="额度提醒">
          <Bell size={21}/>{stats.warning.length>0&&<i/>}
        </button>
        <button className="icon-btn settings" title="设置" aria-label="设置" onClick={()=>open({type:'settings'})}><Settings size={21}/></button>
        <button className={'profile '+space} aria-label={space==='demo'?'示例空间':'我的空间'} onClick={()=>open({type:'workspaces'})} title="切换空间">
          <span className="avatar"><UserRound size={18}/>{alert&&<i/>}</span>
          <span>{space==='demo'?'示例空间':'我的空间'}</span><ChevronDown size={15}/>
        </button>
      </div>
    </div></header>
    <nav className="bottom-nav" aria-label="底部导航">
      {nav.slice(0,2)}
      <button className="new" aria-label="快速添加" onClick={()=>open({type:'new'})}><Plus size={26} strokeWidth={2.4}/></button>
      {nav.slice(2)}
    </nav>
  </>
}

function Header(){
  const {route,now,open,stats,status,space,links,firstRun}=useApp()
  const page=route.page
  const add=()=>{
    if(page==='projects') open({type:'project'})
    else if(page==='subscriptions'||!stats.plans.length)open({type:'subscription'})
    else open({type:'session',projectId:route.projectId,subId:route.subId})
  }
  const action=page==='projects'?'新建项目':page==='subscriptions'||!stats.plans.length?'添加订阅':'记录会话'
  const showSync=privateSync&&((page==='home'&&!firstRun)||page==='subscriptions')
  const linked=showSync&&!!links.size
  return <>
    {space==='personal'&&(status==='conflict'||status==='offline'||status==='large')&&<button className="sync-banner" onClick={()=>open({type:'sync'})}><WifiOff size={16}/>
      {status==='large'?'数据超过同步上限，点此备份本机记录':status==='conflict'?'其他设备也有修改，点此选择要保留的版本':'当前修改已保存在本机，点此检查同步'}</button>}
    <div className="page-heading">
      <div className="page-label"><h1>{pages.find(p=>p.id===page)?.title}</h1>
        {linked?<LiveStrip/>:page==='home'&&<span className="date">{dayName(now)}</span>}
      </div>
      <div className="heading-actions">
        {page==='sessions'&&stats.plans.length+stats.views.length>0&&<button className="btn secondary update" aria-label="导入会话" onClick={()=>open({type:'historyImport'})}><FileUp size={17}/>导入</button>}
        {(page==='home'||page==='subscriptions')&&(links.size?<RefreshButton/>:stats.active.length>0&&<button className="btn secondary update" onClick={()=>open({type:'editUsage'})}>
          <RefreshCw size={17}/>更新额度
        </button>)}
        <button className={(page==='home'&&firstRun?'btn secondary':'btn primary')+(page==='home'&&!firstRun?' home-add':'')} onClick={add}><Plus size={19}/>{action}</button>
      </div>
    </div>
    {showSync&&!linked&&<LiveStrip/>}
  </>
}

function Dashboard({initial}:{initial:Book}){
  const [book,setBook]=useState(initial)
  const bookRef=useRef(initial)
  const [status,setStatus]=useState<Controller['status']>(privateSync?'syncing':'local')
  const live=useLive()
  const [clock,setNow]=useState(Date.now)
  const now=clock+(privateSync?live.offset:0)
  const [route,setRoute]=useState<Route>(currentRoute)
  const [dialogs,show]=useState<Modal[]>([])
  const [githubPrompt,promptGitHub]=useState<Modal>()
  const [toast,setToast]=useState('')
  const [updateReady,setUpdateReady]=useState(false)
  const timer=useRef<number>(0)
  const busy=useRef(false)
  const dialogOpen=dialogs.length>0
  const blocking=useRef(false)
  blocking.current=dialogOpen && dialogs.at(-1)?.type!=='sync'
  const {active:space}=book
  const raw=book[space].ledger
  const base=useMemo(()=>reconcile(raw,now),[raw,now])
  const myData=useMemo(()=>space==='personal'?base:reconcile(book.personal.ledger,now),[space,base,book.personal.ledger,now])
  const feed=space==='personal'?live.feed:null
  const github=useGitHub(space==='personal'&&!base.github?.paused)
  const {data:quotaData,links}=useMemo(()=>projectFeed(base,feed,now,live.status==='ready'),[base,feed,now,live.status])
  const {data,projectLinks}=useMemo(()=>projectGithub(quotaData,github.result?.catalog??null),[quotaData,github.result?.catalog])
  const firstRun=privateSync&&space==='personal'&&!data.subs.length&&!data.sessions.length&&!data.projects.length
  const stats=useMemo(()=>dashboardStats(data,now,links,feed),[data,now,links,feed])
  useEffect(()=>{
    if(live.status==='ready'&&feed?.receivedAt)setNow(Date.now())
  },[feed?.receivedAt,live.status])
  const open=(m:Modal)=>{blocking.current=m.type!=='sync';show(d=>[...d,m])}
  const back=()=>show(d=>d.slice(0,-1))
  const close=useCallback(()=>show([]),[])
  const notify=useCallback((msg:string)=>{
    setToast(msg)
    window.clearTimeout(timer.current)
    timer.current=window.setTimeout(()=>setToast(''),3200)
  },[])
  const replace=useCallback((next:Book)=>{bookRef.current=next;setBook(next)},[])
  const go=(page:Page,filter?:Omit<Route,'page'>)=>{
    const suffix=filter?.projectId?'/project/'+filter.projectId:filter?.subId?'/sub/'+filter.subId:''
    const hash='#'+page+suffix
    if(location.hash!==hash) history.pushState(null,'',hash)
    setRoute({page,...filter})
    close()
    window.scrollTo(0,0)
  }
  const select=(active:Space)=>{
    replace({...bookRef.current,active})
    void selectSpace(active)
    go('home')
  }
  useEffect(()=>{
    if(!privateSync||!('serviceWorker' in navigator))return
    const receive=()=>{
      if(blocking.current)return
      if(bookRef.current.active!=='personal'){
        replace({...bookRef.current,active:'personal'})
        void selectSpace('personal')
      }
      show([{type:'notifications'}])
    }
    const message=(e:MessageEvent)=>{if(e.data?.type==='open-notifications')receive()}
    navigator.serviceWorker.addEventListener('message',message)
    if(location.hash==='#home/notifications'){history.replaceState(null,'','#home');receive()}
    return ()=>navigator.serviceWorker.removeEventListener('message',message)
  },[replace])
  const opened=useRef('')
  useEffect(()=>{
    if(!live.feed||dialogOpen||live.status!=='ready')return
    const key=live.feed.device+'-'+live.feed.pairedAt
    if(opened.current===key)return
    opened.current=key
    if(firstConnection(live.feed)&&bookRef.current.active==='demo'){
      replace({...bookRef.current,active:'personal'})
      void selectSpace('personal')
    }
  },[live.feed,live.status,dialogOpen,replace])
  const sync=useCallback(async (mode?:'local'|'remote')=>{
    if(!privateSync||busy.current) return
    busy.current=true
    const previous=bookRef.current.personal
    setStatus('syncing')
    try{
      const remote=await syncDoc(previous,mode)
      const latest=bookRef.current.personal
      if(latest.stamp!==previous.stamp){
        // A save queued during our own PUT is based on the newly acknowledged
        // snapshot. Advance its base revision but leave the later edits dirty.
        if(!mode&&previous.dirty&&latest.dirty&&latest.rev===previous.rev&&remote.ledger===previous.ledger&&remote.rev===previous.rev+1){
          const personal=await storeDoc('personal',latest,{rev:remote.rev,lastSync:Date.now()})
          replace({...bookRef.current,personal})
        }
        setStatus('syncing')
        window.setTimeout(()=>void sync(),250)
        return
      }
      if(remote.conflict){setStatus('conflict');return}
      if(!mode&&!previous.dirty&&blocking.current&&remote.rev!==previous.rev)return
      if(remote.ledger && (remote.rev!==previous.rev || previous.dirty || mode)){
        const personal=await storeDoc('personal',previous,{ledger:remote.ledger,rev:remote.rev,dirty:false,lastSync:Date.now()})
        const current=bookRef.current
        let active=current.active
        if(!previous.rev && !previous.dirty && active==='demo' && (personal.ledger.subs.length||personal.ledger.projects.length||personal.ledger.sessions.length)){
          active='personal'
          void selectSpace('personal')
        }
        replace({...current,personal,active})
      }
      setStatus('synced')
      if(mode){close();notify('已完成同步')}
    }catch(e){setStatus(e instanceof SizeLimitError?'large':'offline')}
    finally{busy.current=false}
  },[close,notify,replace])

  // All edits are written to IndexedDB first. Stale writes fail instead of
  // silently replacing a newer document from another window.
  const save:Controller['save']=async (ledger,message,target=space,keepOpen=false)=>{
    if(book[target].stamp!==bookRef.current[target].stamp) throw new Error('数据已更新，请重新打开再保存')
    const manual=target==='personal'&&space==='personal'?withoutGithub(ledger,projectLinks,base):ledger
    const clean=dataSchema.safeParse(target==='personal'?withoutReadings(manual,links):manual)
    if(!clean.success) throw new Error('数据格式有误，请检查填写的数值和时间')
    const doc=await storeDoc(target,book[target],{ledger:reconcile(clean.data,Date.now()),dirty:target==='personal'&&privateSync})
    replace({...bookRef.current,[target]:doc,active:target})
    if(target!==space){void selectSpace(target);go('home')}
    if(!keepOpen)close()
    setNow(Date.now())
    if(message)notify(message+(target==='demo'?' · 示例空间':''))
    if(target==='personal') void sync()
  }
  useEffect(()=>{
    const update=()=>setUpdateReady(true)
    const nav=()=>{close();setRoute(currentRoute());window.scrollTo(0,0)}
    if(privateSync&&(location.hash==='#projects/github'||location.hash==='#projects/github-error')){
      const failed=location.hash.endsWith('-error')
      history.replaceState(null,'','#projects')
      if(initial.active!=='personal'){
        replace({...bookRef.current,active:'personal'})
        void selectSpace('personal')
      }
      promptGitHub({type:'github',failed})
    }
    if(location.hash==='#sessions/new' || location.hash==='#subscriptions/update'){
      const m=location.hash==='#sessions/new'?'session':'editUsage'
      history.replaceState(null,'','#'+currentRoute().page)
      show([initial[initial.active].ledger.subs.length?{type:m}:{type:'subscription'}])
    }
    window.addEventListener('popstate',nav)
    window.addEventListener('quota-update',update)
    return ()=>{window.removeEventListener('popstate',nav);window.removeEventListener('quota-update',update)}
  },[close,initial,replace])
  // Let the account ledger initialize before the first GitHub settings form.
  useEffect(()=>{
    if(!githubPrompt||status==='syncing')return
    if(!dialogOpen&&route.page==='projects'&&space==='personal')show([githubPrompt])
    promptGitHub(undefined)
  },[githubPrompt,status,dialogOpen,route.page,space])

  useEffect(()=>{
    const refresh=async()=>{
      if(document.hidden)return
      setNow(Date.now())
      if(dialogOpen||busy.current) return
      const start=bookRef.current
      const latest=await readBook().catch(()=>null)
      if(!latest||blocking.current||busy.current||start!==bookRef.current)return
      if(bookRef.current.personal.stamp!==latest.personal.stamp || bookRef.current.demo.stamp!==latest.demo.stamp)
        replace({...latest,active:bookRef.current.active})
      void sync()
    }
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('online',refresh)
    window.addEventListener('pageshow',refresh)
    if(!dialogOpen) void refresh()
    const id=window.setInterval(refresh,60000)

    return ()=>{
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('online',refresh)
      window.removeEventListener('pageshow',refresh)
      clearInterval(id)
    }
  },[dialogOpen,sync,replace])

  // Recompute at the first effective boundary, even when a form is open.
  useEffect(()=>{
    const reset=stats.planned.reduce((closest,w)=>Math.min(closest,w.next??Infinity),Infinity)
    const next=stats.linked.reduce((at,l)=>l.snapshot&&l.snapshot.at+LIFETIME>now?Math.min(at,l.snapshot.at+LIFETIME):at,reset)
    const delay=Math.min(15000,Math.max(16,next-now+1))
    const id=window.setTimeout(()=>{if(!document.hidden)setNow(Date.now())},delay)
    return ()=>clearTimeout(id)
  },[stats,now])
  const modal=dialogs[dialogs.length-1]||null
  return <AppContext.Provider value={{route,go,open,back,close,modal,data,base,myData,now,space,stats,save,live,links,firstRun,github,projectLinks,select,notify,sync,status,lastSync:book.personal.lastSync}}>
    <Navigation/>
    <main className={'frame'+(route.page==='home'&&links.size?' synced-home':'')}><Header/>
      {route.page==='home'?<Home/>:route.page==='subscriptions'?<Subscriptions/>:route.page==='projects'?<Projects/>:<Sessions key={JSON.stringify(route)}/>}
    </main>
    {updateReady&& !dialogOpen &&<div className="update-prompt">新版本已就绪<button onClick={()=>location.reload()}>立即刷新</button><button onClick={()=>setUpdateReady(false)}>稍后</button></div>}
    {modal&&<Modals key={dialogs.length+modal.type} modal={modal}/>}
    <div className={'toast'+(toast?' visible':'')} role="status">{toast&&<><Check size={17}/>{toast}</>}</div>
  </AppContext.Provider>
}

export default function App(){
  const [initial,set]=useState<Book>()
  const [error,fail]=useState(false)
  useEffect(()=>{readBook().then(set).catch(()=>fail(true))},[])
  if(!initial)return <section className="loading"><img src="./icons/quota.svg" width={48} alt="QuotaFlow"/>{error?<><h2>暂时无法打开数据</h2><p>请检查浏览器的本地存储权限和剩余空间。</p><button className="btn primary" onClick={()=>location.reload()}>重新尝试</button></>:<span>正在打开 QuotaFlow…</span>}</section>
  return <Dashboard initial={initial}/>
}
