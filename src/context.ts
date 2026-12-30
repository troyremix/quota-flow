import {createContext,useContext} from 'react'
import type {Project,Ledger,Session,Subscription} from './core/schema'
import type {LiveProvider} from './core/live'
import type {Space} from './core/storage'
import type {dashboardStats,Links} from './core/projection'
import type {LiveState} from './core/useLive'
import type {GithubState} from './core/useGitHub'
import type {ProjectLinks} from './core/github'

export type Page='home'|'subscriptions'|'projects'|'sessions'
export type Route={page:Page;projectId?:string;subId?:string}
export type Modal=
  | {type:'subscription';sub?:Subscription}
  | {type:'detail';id:string}
  | {type:'livePlan';id:string}
  | {type:'editUsage';id?:string;importMode?:boolean}
  | {type:'project';project?:Project}
  | {type:'projectView';id:string}
  | {type:'github';failed?:boolean}
  | {type:'githubEdit';id:string}
  | {type:'session';subId?:string;projectId?:string;session?:Session}
  | {type:'sessionView';id:string}
  | {type:'models';provider:LiveProvider;modelKey?:string}
  | {type:'news';provider?:LiveProvider}
  | {type:'report';id?:string}
  | {type:'push'}
  | {type:'live'|'settings'|'workspaces'|'notifications'|'new'|'install'|'sync'|'backup'|'usageHelp'|'stats'|'historyImport'}
export type Controller={
  data:Ledger; base:Ledger; myData:Ledger; space:Space;now:number;stats:ReturnType<typeof dashboardStats>
  live:LiveState;links:Links;firstRun:boolean
  github:GithubState;projectLinks:ProjectLinks
  route:Route;go:(page:Page,filter?:Omit<Route,'page'>)=>void
  modal:Modal|null; open:(modal:Modal)=>void;back:()=>void;close:()=>void
  save:(data:Ledger,message:string,space?:Space,keepOpen?:boolean)=>Promise<void>
  select:(space:Space)=>void;notify:(message:string)=>void
  status:'local'|'syncing'|'offline'|'synced'|'conflict'|'large';lastSync:number
  sync:(mode?:'local'|'remote')=>void
}

export const AppContext=createContext<Controller|null>(null)
export const useApp=()=>useContext(AppContext)!
