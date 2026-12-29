import {z} from 'zod'
import {gitLogin,repoName,type GitCatalog,type GitDetails,type GitProject,type Tally} from '../src/core/github'

export type Account={login:string;id:number}
export class RemoteFailure extends Error {
  constructor(readonly status:number, readonly retryAt=0){super('GitHub request failed')}
}
const number=z.number().int().safe().positive()
const iso=z.string().transform(v=>Date.parse(v)).pipe(z.number().int().nonnegative())
const repo=z.object({
  id:number,owner:z.object({id:number,login:gitLogin}),name:repoName,
  fork:z.boolean(),archived:z.boolean(),private:z.boolean(),
  updated_at:iso,pushed_at:iso.nullable(),description:z.string().nullish(),open_issues_count:z.number().int().nonnegative().optional(),
})
const issue=z.object({
  state:z.enum(['open','closed']),state_reason:z.string().nullable().optional(),
  pull_request:z.object({merged_at:z.string().nullish()}).optional(),
  milestone:z.object({number,title:z.string(),due_on:iso.nullable(),state:z.string()}).nullish(),
})
const commits=z.array(z.object({sha:z.string().regex(/^[a-f0-9]{7,64}$/i),commit:z.object({
  committer:z.object({date:iso}).nullable(),message:z.string().optional(),
})})).max(1)
export function commitTitle(text?:string){
  return (text??'').trim().split(/[\r\n]/,1)[0].replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ')
    .trim().slice(0,160).replace(/[\uD800-\uDBFF]$/,'')
}
const empty=():Tally=>({done:0,total:0})
const noDetails=():GitDetails=>({issues:null,pulls:null,checklist:null,milestones:[],commits:null,commitAt:null,sha:null})
const github='https://api.github.com'
const headers={'User-Agent':'QuotaFlow-Projects/1.0','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}
const hasNext=(r:Response)=>/<[^>]*>;\s*rel="next"/.test(r.headers.get('link')??'')
const age=60_000
export async function bounded(r:Response,max:number){
  if(+String(r.headers.get('Content-Length')??0)>max){await r.body?.cancel();throw new RemoteFailure(413)}
  if(!r.body)return ''
  const read=r.body.getReader(),decoder=new TextDecoder()
  let bytes=0,text=''
  for(;;){
    const {value,done}=await read.read()
    if(done)return text+decoder.decode()
    bytes+=value.length
    if(bytes>max){await read.cancel();throw new RemoteFailure(413)}
    text+=decoder.decode(value,{stream:true})
  }
}
export async function callGithub(path:string,token='',method:'GET'|'POST'='GET',body?:unknown,accept?:string){
  if(!path.startsWith('/')||path.startsWith('//')||/[\s\\]/.test(path))throw new RemoteFailure(400)
  const r=await fetch(github+path,{method,headers:{
    ...headers,...(token?{Authorization:'Bearer '+token}:{}),...(accept?{Accept:accept}:{}),
    ...(method==='POST'?{'Content-Type':'application/json'}:{}),
  },body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(6500)})
  if(!r.ok){
    await r.body?.cancel()
    const limit=r.status===429||r.status===403&&(r.headers.get('x-ratelimit-remaining')==='0'||r.headers.has('retry-after'))
    const retry=limit?Math.max(Date.now()+age,Number(r.headers.get('retry-after')||0)*1000+Date.now(),
      r.headers.get('x-ratelimit-remaining')==='0'?Number(r.headers.get('x-ratelimit-reset')||0)*1000:0):0
    throw new RemoteFailure(r.status,retry)
  }
  return r
}
export const json=async(r:Response):Promise<unknown>=>JSON.parse(await bounded(r,3_500_000))

// Never infer completion from the number of commits. GitHub's issues list
// includes pull requests, including PRs linked to the same work as an issue.
export const workCounts=(input:unknown)=>workCountsParsed(z.array(issue).parse(input))
function workCountsParsed(input:z.infer<typeof issue>[]){
  const issues=empty(),pulls={open:0,total:0,merged:0}
  const milestones=new Map<number,GitDetails['milestones'][number]>()
  for(const value of input){
    if(value.pull_request){
      pulls.total++
      if(value.state==='open')pulls.open++
      else if(value.pull_request.merged_at)pulls.merged++
      continue
    }
    if(value.state==='closed'&&['not_planned','duplicate'].includes(value.state_reason??''))continue
    const closed=Number(value.state==='closed')
    issues.total++
    issues.done+=closed
    const m=value.milestone
    if(m){
      const item=milestones.get(m.number)??{number:m.number,title:m.title.slice(0,140),due:m.due_on,counts:empty()}
      item.counts.total++
      item.counts.done+=closed
      milestones.set(m.number,item)
    }
  }
  const order=[...milestones.values()].sort((a,b)=>
    Number(a.counts.done===a.counts.total)-Number(b.counts.done===b.counts.total)||
    (a.due??Infinity)-(b.due??Infinity)||b.number-a.number)
  return {issues,pulls,milestones:order.slice(0,25)}
}

// Only the counts leave the worker. Ignore examples in fenced blocks and
// HTML comments, which often contain templates for an empty task list.
export function taskList(text:string){
  const out=empty()
  let fence=''
  for(const line of text.replace(/<!--[\s\S]*?(?:-->|$)/g,'').split(/\r?\n/)){
    const block=line.match(/^\s*(`{3,}|~{3,})/)
    if(block){
      if(!fence)fence=block[1]
      else if(block[1].startsWith(fence)&&!line.slice(block[0].length).trim())fence=''
      continue
    }
    if(fence)continue
    const item=line.match(/^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\](?:\s+|$)/)
    if(item){out.total++;if(item[1]!==' ')out.done++}
  }
  return out
}
type Options={login:string;id:number;token?:string;now:number;force?:boolean;previous?:GitCatalog|null}
export async function readRepositories(options:Options){
  const {login,id,token='',now,previous}=options
  const account=gitLogin.parse(login)
  const old=new Map(previous?.projects.map(p=>[p.id,p]))
  const rows=new Map<string,GitProject>()
  let remaining=token?37:46
  let retryAt=0
  const started=Date.now()
  const reserve=()=>{
    if(retryAt||remaining<=0||Date.now()-started>16500)throw new RemoteFailure(0,retryAt)
    remaining--
  }
  const call=async(path:string,accept?:string)=>{
    reserve()
    try{return await callGithub(path,token,'GET',undefined,accept)}
    catch(e){if(e instanceof RemoteFailure&&e.retryAt)retryAt=e.retryAt;throw e}
  }
  const load=async (installed:boolean)=>{
    for(let page=1;page<=6;page++){
      const path=installed?'/installation/repositories?per_page=100&page='+page:
        '/users/'+account+'/repos?type=owner&sort=pushed&per_page=100&page='+page
      const response=await call(path)
      const data=await json(response)
      const repos=installed?z.object({repositories:z.array(repo)}).parse(data).repositories:z.array(repo).parse(data)
      for(const r of repos){
        if(r.owner.id!==id||r.owner.login.toLowerCase()!==account.toLowerCase())throw new RemoteFailure(403)
        if(!installed&&r.private)continue
        const key='gh_r_'+r.id
        const last=old.get(key)
        const changed=!last||last.pushedAt!==(r.pushed_at??0)||last.updatedAt!==r.updated_at||last.name!==r.name||
          last.openCount!==r.open_issues_count||last.private!==r.private||!!last.recent
        rows.set(key,{id:key,name:r.name,private:r.private,description:r.description?.trim().slice(0,600)??'',
          fork:r.fork,archived:r.archived,updatedAt:r.updated_at,pushedAt:r.pushed_at??0,board:null,openCount:r.open_issues_count,
          sampledAt:last?.sampledAt??0,details:last?.details??null,incomplete:changed||!!last?.incomplete,
          ...(!r.private&&last?.recent?{recent:last.recent}:{})})
      }
      if(!hasNext(response))return
    }
    throw new RemoteFailure(413)
  }
  // A restricted installation may contain just one private repository.
  // Discover public owner repositories independently in that case too.
  await load(false)
  if(token)await load(true)
  if(rows.size>600)throw new RemoteFailure(413)
  // A manual refresh checks the index immediately. Reserve the anonymous
  // quota for changed repositories, including issue and PR transitions.
  const recheck=token?(options.force?0:5):options.force?45:90
  const todo=[...rows.values()].filter(p=>p.incomplete||now-p.sampledAt>=recheck*age)
    .sort((a,b)=>Number(b.incomplete)-Number(a.incomplete)||Number(a.fork||a.archived)-Number(b.fork||b.archived)||
      a.sampledAt-b.sampledAt||b.pushedAt-a.pushedAt)
  const details=async(p:GitProject)=>{
    const root='/repos/'+account+'/'+p.name
    const before=old.get(p.id)
    const samePush=before&&before.pushedAt===p.pushedAt
    const d={...noDetails(),...p.details}
    let incomplete=false
    try{
      const tasks:z.infer<typeof issue>[]=[]
      for(let page=1;page<=10;page++){
        const r=await call(root+'/issues?state=all&per_page=100&page='+page)
        tasks.push(...z.array(issue).parse(await json(r)))
        if(!hasNext(r))break
        if(page===10)throw new RemoteFailure(413)
      }
      Object.assign(d,workCountsParsed(tasks))
    }catch(e){
      if(e instanceof RemoteFailure&&e.status===410)Object.assign(d,workCounts([]))
      else incomplete=true
    }
    if(!samePush||d.commits===null||d.sha&&d.subject===undefined||before?.incomplete||before?.recent||before?.name!==p.name){
      try{
        const response=await call(root+'/commits?per_page=1')
        const list=commits.parse(await json(response))
        const last=response.headers.get('link')?.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/)
        d.commits=last?Number(last[1]):hasNext(response)?null:list.length
        d.commitAt=list[0]?.commit.committer?.date??null
        d.sha=list[0]?.sha??null
        d.subject=commitTitle(list[0]?.commit.message)
        if(p.recent?.sha===d.sha&&p.recent?.checklist)d.checklist=p.recent.checklist
        delete p.recent
      }catch(e){
        if(e instanceof RemoteFailure&&e.status===409){d.commits=0;d.commitAt=null;d.sha=null;delete d.subject;delete p.recent}
        else incomplete=true
      }
    }
    if(!d.issues?.total&&d.commits!==0&&(!samePush||!d.checklist||before?.incomplete||before?.recent||before?.details?.issues?.total)){
      try{
        let r:Response
        if(p.private){
          r=await call(root+'/readme','application/vnd.github.raw+json')
        }else{
          reserve()
          r=await fetch('https://raw.githubusercontent.com/'+account+'/'+p.name+'/HEAD/README.md',
            {redirect:'error',signal:AbortSignal.timeout(5000)})
          if(!r.ok){await r.body?.cancel();throw new RemoteFailure(r.status)}
        }
        d.checklist=taskList(await bounded(r,480_000))
      }catch(e){
        if(e instanceof RemoteFailure&&e.status===404)d.checklist=empty()
        else incomplete=true
      }
    }
    p.details=d
    p.incomplete=incomplete
    p.sampledAt=incomplete?before?.sampledAt??0:now
  }
  const next=async()=>{
    while(todo.length&&remaining&&!retryAt&&Date.now()-started<=16500){
      const p=todo.shift()
      if(p)await details(p)
    }
  }
  await Promise.all(Array.from({length:5},next))
  const projects=[...rows.values()].sort((a,b)=>b.pushedAt-a.pushedAt)
  const limited=projects.some(p=>p.incomplete)
  return {catalog:{login:account,at:now,projects,limited},retryAt}
}

const boardTask=z.object({
  isArchived:z.boolean(),
  type:z.string(),
  content:z.object({state:z.string().optional(),stateReason:z.string().nullable().optional()}).nullable(),
  status:z.object({name:z.string().optional()}).nullable(),
})
export function boardProgress(nodes:unknown){
  const t=empty()
  for(const task of z.array(boardTask).parse(nodes)){
    if(task.isArchived||task.type==='REDACTED'||!task.content&&task.type!=='DRAFT_ISSUE')continue
    if(['NOT_PLANNED','DUPLICATE'].includes(task.content?.stateReason??''))continue
    const status=task.status?.name?.trim()
    if(status&&/^(?:cancelled|canceled|not planned|已取消|不计划)$/i.test(status))continue
    t.total++
    if(status?/^(?:done|complete|completed|finished|已完成|完成|已发布|已交付)$/i.test(status):
      task.content?.state==='MERGED'||task.type==='ISSUE'&&task.content?.state==='CLOSED')t.done++
  }
  return t
}
const boardData=z.object({
  number,public:z.boolean(),title:z.string(),shortDescription:z.string().nullable(),updatedAt:iso,closed:z.boolean(),
  items:z.object({nodes:z.array(boardTask),pageInfo:z.object({hasNextPage:z.boolean()})}),
})
export const boardQuery='query QuotaFlow($login:String!){user(login:$login){projectsV2(first:30){pageInfo{hasNextPage} nodes{ number title public shortDescription closed updatedAt items(first:100){pageInfo{hasNextPage} nodes{isArchived type status:fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}} content{... on Issue{state stateReason} ... on PullRequest{state}}}}}}}}'
const boardsResponse=z.object({data:z.object({user:z.object({projectsV2:z.object({
  nodes:z.array(boardData),pageInfo:z.object({hasNextPage:z.boolean()}),
})})})})
export async function readBoards(login:string,token:string,now:number){
  const body=await json(await callGithub('/graphql',token,'POST',{query:boardQuery,variables:{login}}))
  if(!body||typeof body!=='object'||'errors' in body)throw new RemoteFailure(403)
  const {nodes,pageInfo}=boardsResponse.parse(body).data.user.projectsV2
  const projects:GitProject[]=nodes.map(b=>({
    id:'gh_b_'+b.number,board:b.number,name:b.title.trim().slice(0,160)||'Project '+b.number,
    description:b.shortDescription?.trim().slice(0,600)??'',private:!b.public,
    archived:b.closed,fork:false,updatedAt:b.updatedAt,pushedAt:0,sampledAt:now,
    details:{...noDetails(),issues:b.items.pageInfo.hasNextPage?null:boardProgress(b.items.nodes)},
    incomplete:b.items.pageInfo.hasNextPage,
  }))
  return {projects,partial:pageInfo.hasNextPage||projects.some(p=>p.incomplete)}
}
