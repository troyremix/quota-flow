import type {Modal} from '../context'
import {useApp} from '../context'
import {SubscriptionEditor, SubscriptionDetail, UsageEditor} from './Subscription'
import {ProjectEditor,ProjectView,SessionEditor,SessionView} from './Work'
import {HistoryImport} from './HistoryImport'
import {Report} from './Report'
import {PushSettings} from './Push'
import {Models,NewsSheet} from './Models'
import {Auxiliary} from './Settings'
import {GitEditor,GitSettings} from './GitHub'
import {LiveDetail,LiveSetup,LivePlan} from './Live'

export function Modals({modal:m}:{modal:Modal}){
  const {data,links,stats,projectLinks}=useApp()
  switch(m.type){
    case 'subscription':return <SubscriptionEditor existing={m.sub}/>
    case 'report':return <Report id={m.id}/>
    case 'push':return <PushSettings/>
    case 'models':return <Models provider={m.provider} modelKey={m.modelKey}/>
    case 'news':return <NewsSheet provider={m.provider}/>
    case 'live':return <LiveSetup/>
    case 'livePlan':{
      const link=links.get(m.id)
      return link?<LivePlan link={link}/>:<LiveSetup/>
    }
    case 'detail':{
      const link=links.get(m.id),sub=data.subs.find(s=>s.id===m.id)
      return link?<LiveDetail link={link}/>:sub?<SubscriptionDetail sub={sub}/>:<LiveSetup/>
    }
    case 'editUsage':return links.size&&(!stats.manual.some(v=>!v.sub.paused)||links.has(m.id??''))?<LiveSetup/>:<UsageEditor subId={m.id} importMode={m.importMode}/>
    case 'github':return <GitSettings failed={m.failed}/>
    case 'githubEdit':{
      const link=projectLinks.get(m.id)
      return link?<GitEditor link={link}/>:<GitSettings/>
    }
    case 'project':return <ProjectEditor existing={m.project}/>
    case 'projectView':{
      const p=data.projects.find(p=>p.id===m.id)
      return p?<ProjectView project={p}/>:<GitSettings/>
    }
    case 'session':return <SessionEditor preset={m}/>
    case 'historyImport':return <HistoryImport/>
    case 'sessionView':{
      const session=data.sessions.find(s=>s.id===m.id)
      return session?<SessionView session={session}/>:<LiveSetup/>
    }
    default:return <Auxiliary type={m.type}/>
  }
}
