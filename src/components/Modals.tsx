import type {Modal} from '../context'
import {useApp} from '../context'
import {SubscriptionEditor, SubscriptionDetail, UsageEditor} from './Subscription'
import {ProjectEditor,ProjectView,SessionEditor,SessionView} from './Work'
import {HistoryImport} from './HistoryImport'
import {Auxiliary} from './Settings'

export function Modals({modal:m}:{modal:Modal}){
  const {data}=useApp()
  switch(m.type){
    case 'subscription':return <SubscriptionEditor existing={m.sub}/>
    case 'detail':return <SubscriptionDetail sub={data.subs.find(s=>s.id===m.id)!}/>
    case 'editUsage':return <UsageEditor subId={m.id} importMode={m.importMode}/>
    case 'project':return <ProjectEditor existing={m.project}/>
    case 'projectView':return <ProjectView project={data.projects.find(p=>p.id===m.id)!}/>
    case 'session':return <SessionEditor preset={m}/>
    case 'historyImport':return <HistoryImport/>
    case 'sessionView':return <SessionView session={data.sessions.find(s=>s.id===m.id)!}/>
    default:return <Auxiliary type={m.type}/>
  }
}
