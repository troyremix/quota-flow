import {gitLogin,repoName,type GitCatalog,type GitProject} from '../src/core/github'
import {bounded,commitTitle,taskList} from './github-client'

// GitHub's public default-branch Atom feed supplies commits, not repository
// inventory, private data, issue status or an all-time commit count. Parse only
// its fixed IDs, timestamps and first-line titles. Never render feed HTML or follow a supplied URL.
export function branchFeed(xml:string,login:string,project:GitProject){
  if(project.private||project.board||!repoName.safeParse(project.name).success||
    !gitLogin.safeParse(login).success||/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/.test(xml))return null
  const [head,...entries]=xml.split('<entry>')
  const key='tag:github.com,2008:/'+login+'/'+project.name+'/commits/'
  if(!head.includes('<feed xmlns="http://www.w3.org/2005/Atom"')||!xml.trimEnd().endsWith('</feed>'))return null
  const top=head.match(/<id>([^<]+)<\/id>/)?.[1]
  const ids:string[]=[]
  let commitAt=0,subject=''
  for(const raw of entries.slice(0,40)){
    const entry=raw.split('</entry>')[0]
    const sha=entry.match(/<id>tag:github\.com,2008:Grit::Commit\/([a-f0-9]{40})<\/id>/)?.[1]
    if(!sha||ids.includes(sha))return null
    if(!ids.length){
      if(top!==key+sha)return null
      const title=entry.match(/<title(?: type="text")?>([^<]{1,2048})<\/title>/)?.[1]
      if(title)subject=commitTitle(title.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&'))
      commitAt=Date.parse(entry.match(/<updated>([^<]+)<\/updated>/)?.[1]??'')
    }
    ids.push(sha)
  }
  if(!ids.length||!Number.isSafeInteger(commitAt)||commitAt<=0)return null
  const checkpoint=project.details?.sha
  const after=checkpoint?ids.indexOf(checkpoint):-1
  return {sha:ids[0],commitAt,...(subject?{subject}:{}),after:after>0?after:null}
}

async function readActivity(login:string,p:GitProject){
  const root=login+'/'+p.name
  const res=await fetch('https://github.com/'+root+'/commits/HEAD.atom',{
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4200),
    headers:{'User-Agent':'QuotaFlow-Projects/1.0','Accept':'application/atom+xml'},
  })
  if(!res.ok||!res.headers.get('content-type')?.startsWith('application/atom+xml')){
    await res.body?.cancel()
    return false
  }
  const recent=branchFeed(await bounded(res,400000),login,p)
  if(!recent)return false
  // Keep the newer observation when feeds are cached out of order.
  if(recent.sha===p.details?.sha||recent.sha===p.recent?.sha){
    if(recent.subject&&p.details?.sha===recent.sha)p.details.subject=recent.subject
    if(recent.subject&&p.recent?.sha===recent.sha)p.recent.subject=recent.subject
    return true
  }
  if(recent.commitAt<(p.recent?.commitAt??p.details?.commitAt??0))return false
  p.recent=recent
  if(p.details?.issues?.total===0){
    try{
      const readme=await fetch('https://raw.githubusercontent.com/'+root+'/'+recent.sha+'/README.md',
        {credentials:'omit',redirect:'error',signal:AbortSignal.timeout(3500)})
      if(readme.ok)p.recent.checklist=taskList(await bounded(readme,480000))
      else{
        await readme.body?.cancel()
        if(readme.status===404)p.recent.checklist={done:0,total:0}
      }
    }catch{/* Preserve the last measured checklist until the next REST sync. */}
  }
  return true
}

export async function readPublicActivity(input:GitCatalog,now:number):Promise<GitCatalog>{
  const login=gitLogin.parse(input.login)
  const projects=input.projects.map(p=>({...p}))
  const todo=projects.filter(p=>!p.private&&!p.board&&!p.archived&&repoName.safeParse(p.name).success)
    .sort((a,b)=>Number(a.fork)-Number(b.fork)||b.pushedAt-a.pushedAt).slice(0,16)
  const total=todo.length
  const started=Date.now()
  let read=0
  const next=async()=>{
    while(todo.length&&Date.now()-started<11500){
      const p=todo.shift()
      if(!p)return
      try{if(await readActivity(login,p))read++}catch{/* A single unavailable feed must not hide other projects. */}
    }
  }
  await Promise.all(Array.from({length:4},next))
  projects.sort((a,b)=>Math.max(b.recent?.commitAt??0,b.pushedAt)-Math.max(a.recent?.commitAt??0,a.pushedAt))
  return {...input,projects,feed:{at:now,read,total}}
}
