import {z} from 'zod'
import type {Ledger,Project,GitChoice} from './schema'

const count=z.number().int().nonnegative().safe()
const tally=z.object({done:count,total:count}).refine(x=>x.done<=x.total)
export type Tally=z.infer<typeof tally>
export const gitLogin=z.string().regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/)
export const repoName=z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/).refine(v=>v!=='.'&&v!=='..')
export const repositoryDetails=z.object({
  issues:tally.nullable(),pulls:z.object({open:count,merged:count,total:count}).nullable(),
  milestones:z.array(z.object({number:count.positive(),title:z.string().max(140),counts:tally,due:count.nullable()})).max(25),
  checklist:tally.nullable(),
  subject:z.string().max(160).optional(),commits:count.nullable(),commitAt:count.nullable(),sha:z.string().regex(/^[a-f0-9]{7,64}$/i).nullable(),
})
export type GitDetails=z.infer<typeof repositoryDetails>
export const gitProject=z.object({
  id:z.string().regex(/^gh_[rb]_[1-9]\d{0,19}$/),
  name:z.string().min(1).max(160),description:z.string().max(600),private:z.boolean(),
  archived:z.boolean(),fork:z.boolean(),updatedAt:count,pushedAt:count,
  board:count.positive().nullable(),details:repositoryDetails.nullable(),
  sampledAt:count,incomplete:z.boolean(),openCount:count.optional(),
  recent:z.object({subject:z.string().max(160).optional(),sha:z.string().regex(/^[a-f0-9]{40}$/),commitAt:count,after:count.nullable(),checklist:tally.optional()}).optional(),
}).refine(p=>p.board===null?p.id.startsWith('gh_r_')&&repoName.safeParse(p.name).success:p.id.startsWith('gh_b_'))
export type GitProject=z.infer<typeof gitProject>
export const gitCatalog=z.object({
  login:gitLogin,at:count,projects:z.array(gitProject).max(1000),limited:z.boolean(),
  feed:z.object({at:count,read:count,total:count}).optional(),
}).refine(c=>new Set(c.projects.map(p=>p.id)).size===c.projects.length)
export type GitCatalog=z.infer<typeof gitCatalog>
export const gitResponse=z.object({
  catalog:gitCatalog.nullable(),state:z.enum(['public','install','connected','unavailable','unconfigured']),
  canInstall:z.boolean(),installUrl:z.string().regex(/^https:\/\/github\.com\/(?:apps\/[a-z0-9-]+\/installations\/new|settings\/installations\/[1-9]\d*)$/i).nullable(),
  boards:z.enum(['unknown','ok','restricted','partial']),
  warning:z.enum(['rate','offline','partial','install','busy']).nullable(),
  retryAt:count,now:count,
})
export type GitResponse=z.infer<typeof gitResponse>
export type GitPreferences=NonNullable<Ledger['github']>
export const gitPage=(login:string,p:GitProject)=>p.board?
  'https://github.com/users/'+login+'/projects/'+p.board:'https://github.com/'+login+'/'+p.name
export const tallyPercent=(t:Tally|null|undefined)=>t?.total?
  (t.done===t.total?100:Math.min(99,Math.round(t.done*100/t.total))):null

export function measurement(p:GitProject,choice:GitChoice={}){
  const d=p.details
  const checklist=p.recent?.checklist??d?.checklist
  const milestone=d?.milestones.find(m=>m.number===choice.milestone)
  const [label,tasks]:[string,Tally|null]=p.board?['看板任务',d?.issues??null]:
    choice.milestone?['里程碑',milestone?.counts??null]:
    d?.issues?.total?['Issues',d.issues]:
    checklist?.total&&d?.issues?['README 任务',checklist]:['Issues',d?.issues??null]
  const automatic=tallyPercent(tasks)
  return {label,tasks,automatic,value:choice.manual??automatic}
}
export type ProjectLink=ReturnType<typeof measurement>&{
  item:GitProject; choice:GitChoice; source?:Project; project:Project
}
export type ProjectLinks=Map<string,ProjectLink>
export function isIncluded(item:GitProject,pref:GitPreferences){
  return !pref.choices?.[item.id]?.hidden&&(!item.fork||pref.forks)&&(!item.archived||pref.archived)
}
export function projectOrder(ledger:Ledger,projects:Project[]){
  const pins=ledger.projectNotes
  const recent=new Map<string,number>()
  for(const s of ledger.sessions)if(s.projectId)recent.set(s.projectId,Math.max(recent.get(s.projectId)??0,s.at))
  const time=(p:Project)=>Math.max(p.updatedAt,recent.get(p.id)??0)
  return [...projects].sort((a,b)=>Number(!!pins?.[b.id]?.pinned)-Number(!!pins?.[a.id]?.pinned)||time(b)-time(a))
}
export function setProjectNote(ledger:Ledger,id:string,pinned:boolean,next:string){
  const projectNotes={...ledger.projectNotes}
  if(pinned||next.trim())projectNotes[id]={pinned,next:next.trim()}
  else delete projectNotes[id]
  return {...ledger,projectNotes}
}
export function projectGithub(ledger:Ledger,catalog:GitCatalog|null){
  const links:ProjectLinks=new Map()
  const prefs=ledger.github??{}
  if(!catalog||prefs.paused)return {data:{...ledger,projects:projectOrder(ledger,ledger.projects)},projectLinks:links}
  const generated:Project[]=[]
  const locals=new Map(ledger.projects.map(p=>[p.id,p]))
  for(const item of catalog.projects){
    if(!isIncluded(item,prefs))continue
    const choice=prefs.choices?.[item.id]??{}
    const source=choice.localId?locals.get(choice.localId):undefined
    const id=source?.id??item.id
    if((!source&&locals.has(id))||links.has(id))continue
    const metric=measurement(item,choice)
    const project:Project={
      id,name:source?.name??item.name.slice(0,64).replace(/[\uD800-\uDBFF]$/,''),
      description:source?.description||item.description,icon:source?.icon??(item.board?'box':'code'),
      color:source?.color??(item.board?'purple':'blue'),
      progress:metric.value??0,
      updatedAt:Math.max(source?.updatedAt??0,item.pushedAt,item.updatedAt,item.recent?.commitAt??0,choice.editedAt??0),
    }
    links.set(id,{item,source,choice,project,...metric})
    generated.push(project)
  }
  const projects=projectOrder(ledger,ledger.projects.filter(p=>!links.has(p.id)).concat(generated))
  return {data:{...ledger,projects},projectLinks:links}
}

export function setGitChoice(ledger:Ledger,id:string,choice:GitChoice){
  const choices={...ledger.github?.choices,[id]:choice}
  if(!Object.values(choice).some(v=>v!==undefined&&v!==false))delete choices[id]
  const target=choice.localId
  const from=ledger.projectNotes?.[id]
  const next=target&&from&&!ledger.projectNotes?.[target]?setProjectNote(ledger,target,from.pinned,from.next):ledger
  return {...next,github:{...ledger.github,choices}}
}

// Strip virtual rows when saving an unrelated change. A progress update
// during a session becomes a deliberate override, including an explicit 0.
export function withoutGithub(data:Ledger,links:ProjectLinks,base:Ledger):Ledger{
  if(!links.size||data.projects===base.projects)return data
  let result=data
  const original=new Map(base.projects.map(p=>[p.id,p]))
  const virtual=new Set<string>()
  const edited=new Map<string,Project>()
  for(const p of data.projects){
    const l=links.get(p.id)
    // A backup and the manual project editor contain the original rows,
    // even when one of them shares an ID with a currently linked view.
    if(!l||(l.source&&p!==l.project)){edited.set(p.id,p);continue}
    virtual.add(p.id)
    if(p!==l.project&&p.progress!==l.project.progress){
      result=setGitChoice(result,l.item.id,{...l.choice,manual:p.progress,editedAt:p.updatedAt})
    }
  }
  if(!virtual.size)return result
  const projects=[...edited.values()].filter(p=>!original.has(p.id))
  for(const p of base.projects){
    if(virtual.has(p.id))projects.push(p)
    else if(edited.has(p.id))projects.push(edited.get(p.id)!)
  }
  return {...result,projects}
}
