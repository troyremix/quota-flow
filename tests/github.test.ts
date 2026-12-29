import assert from 'node:assert/strict'
import test from 'node:test'
import {generateKeyPairSync,randomBytes,verify} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {gzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import type {Database} from '../worker/api'
import {githubAPI} from '../worker/github'
import {branchFeed,readPublicActivity} from '../worker/github-feed'
import {githubRegistration,type GitEnv} from '../worker/github-app'
import {workCounts,boardProgress,taskList,readRepositories} from '../worker/github-client'
import {gitResponse,projectGithub,measurement,tallyPercent,withoutGithub,setGitChoice,type GitResponse} from '../src/core/github'
import {emptyLedger,dataSchema,type Project} from '../src/core/schema'

const now=Date.parse('2026-03-25T11:00:00Z')
const site='https://app.example.com'
const viewer='site-owner'
const sample={id:997,owner:{login:'dev',id:12},name:'demo',private:false,fork:false,archived:false,
  description:'Small sample',open_issues_count:2,pushed_at:new Date(now).toISOString(),updated_at:new Date(now).toISOString()}
const work=[{state:'open'},{state:'closed',state_reason:'completed'},{state:'closed',state_reason:'not_planned'},
  {state:'closed',state_reason:'duplicate'},{state:'closed',pull_request:{merged_at:'2026-03-24T00:00:00Z'}},
  {state:'open',pull_request:{merged_at:null}}]

function setup(){
  const sql=new DatabaseSync(':memory:')
  for(const name of ['0000_ledgers','0001_quota_feeds','0002_github'])sql.exec(readFileSync('drizzle/'+name+'.sql','utf8'))
  const env:GitEnv={
    DB:{prepare(query:string){
      const s=sql.prepare(query)
      return {bind(...args:(number|string)[]){
        return {first:()=>s.get(...args)??null,run:()=>({meta:{changes:s.run(...args).changes}})}
      }}
    }} as unknown as Database,
    QF_GH_ACCOUNT:'dev:12',QF_GH_VIEWER:viewer,QF_GH_KEY:randomBytes(32).toString('base64'),
  }
  return {sql,env}
}
const request=(action?:string,owner=viewer,path='/api/github',origin=site)=>new Request(site+path,{
  headers:{'X-QuotaFlow':'1','Content-Type':'application/json','oai-authenticated-user-id':owner,Origin:origin},
  method:action?'POST':'GET',body:action?JSON.stringify({action}):undefined,
})
const response=async (r:Response):Promise<GitResponse>=>{assert.equal(r.status,200);return gitResponse.parse(await r.json())}
function simulated(t:{after(fn:()=>void):void},run:(url:URL,o:RequestInit)=>Response){
  const saved=globalThis.fetch
  globalThis.fetch=async (input,init={})=>run(new URL(String(input)),init)
  t.after(()=>{globalThis.fetch=saved})
}
function repoReply(url:URL,repo=sample){
  if(url.pathname==='/users/dev/repos')return Response.json([repo])
  if(url.pathname.endsWith('/issues'))return Response.json(work)
  if(url.pathname.endsWith('/commits'))return Response.json([{sha:'a'.repeat(40),commit:{committer:{date:sample.pushed_at}}}],{
    headers:{Link:'<https://api.github.com/repos/dev/demo/commits?per_page=1&page=18>; rel="last"'}})
  return new Response(null,{status:404})
}

test('Issues, PRs, duplicate closures, milestones and task files have distinct denominators',()=>{
  const milestone={number:2,title:'v1',state:'open',due_on:null}
  const v=workCounts(work.map(x=>({...x,milestone})))
  assert.deepEqual(v.issues,{done:1,total:2})
  assert.deepEqual(v.pulls,{open:1,total:2,merged:1})
  assert.deepEqual(v.milestones[0].counts,{done:1,total:2})
  assert.deepEqual(taskList('- [x] a\n+ [ ] b\n~~~\n- [x] ignored\n~~~\n<!-- - [x] ignored -->\n1. [X] c'),{done:2,total:3})
  assert.equal(tallyPercent({done:0,total:0}),null)
  assert.equal(tallyPercent({done:499,total:500}),99)
  assert.equal(tallyPercent({done:5,total:5}),100)
  assert.deepEqual(boardProgress([{type:'DRAFT_ISSUE',status:{name:'Done'},content:{},isArchived:false},
    {type:'ISSUE',status:null,content:{state:'OPEN'},isArchived:false},
    {type:'ISSUE',status:null,content:{state:'CLOSED'},isArchived:true},
    {type:'PULL_REQUEST',status:null,content:{state:'CLOSED'},isArchived:false}]),{done:1,total:3})
})

test('the public cloud check never requests private projects and signed-in refresh uses a shared, bounded cache',async t=>{
  const {env,sql}=setup()
  let calls=0
  simulated(t,(url,opts)=>{
    assert.equal(opts.redirect,'error')
    assert.equal(new Headers(opts.headers).has('Authorization'),false)
    calls++
    return repoReply(url)
  })
  for(const owner of ['', 'other'])assert.equal((await githubAPI(request(undefined,owner),env,now)).status,401)
  assert.equal((await githubAPI(request('register',viewer,'/api/github','https://other.test'),env,now)).status,403)
  assert.equal((await githubAPI(request('connect'),env,now)).status,400)
  const health=await githubAPI(request(undefined,'','/api/github/public'),env,now)
  assert.equal((await health.json()).originals,1)
  const r=await githubAPI(request(),env,now+1)
  assert.equal(r.headers.get('Cache-Control'),'private, no-store')
  const snap=await response(r)
  assert.equal(snap.catalog?.projects[0].details?.commits,18)
  assert.equal(snap.catalog?.projects[0].details?.issues?.total,2)
  assert.equal(snap.catalog?.projects[0].incomplete,false)
  assert.equal(calls,3)
  await response(await githubAPI(request('refresh'),env,now+3000))
  assert.equal(calls,3)
  assert.equal(sql.prepare('SELECT count(*) AS n FROM ledgers').get()?.n,0)
})

test('manual percentages survive renames and unrelated edits, clearing them restores live counts and keeps session identity',async t=>{
  simulated(t,url=>repoReply(url))
  const {catalog}=await readRepositories({login:'dev',id:12,now})
  const base=emptyLedger()
  const p:Project={name:'Old name',id:'existing',progress:36,color:'blue',icon:'code',description:'local',updatedAt:now}
  base.projects.push(p)
  const item=catalog.projects[0]
  const linked=setGitChoice(base,item.id,{localId:p.id,manual:77})
  const {data,projectLinks}=projectGithub(linked,catalog)
  assert.equal(data.projects.length,1)
  assert.equal(data.projects[0].progress,77)
  assert.equal(data.projects[0].name,p.name)
  assert.deepEqual(withoutGithub(data,projectLinks,linked),linked)
  const renamed={...linked,projects:[{...p,name:'New local name',progress:7}]}
  assert.deepEqual(withoutGithub(renamed,projectLinks,linked),renamed)
  assert.deepEqual(withoutGithub({...linked,projects:[]},projectLinks,linked).projects,[])
  assert.equal(projectGithub(renamed,catalog).data.projects[0].progress,77)
  item.name='renamed'
  assert.equal(projectGithub(linked,catalog).data.projects[0].progress,77)
  const reset=setGitChoice(linked,item.id,{localId:p.id})
  assert.equal(projectGithub(reset,catalog).data.projects[0].progress,50)
  assert.equal(projectGithub(setGitChoice(linked,item.id,{hidden:true}),catalog).data.projects[0].progress,36)
  const feed=projectGithub(base,catalog)
  assert.equal(feed.data.projects.length,2)
  assert.equal(feed.projectLinks.get(item.id)?.project.id,item.id)
  assert.deepEqual(withoutGithub(feed.data,feed.projectLinks,base),base)
  const advance=withoutGithub({...feed.data,projects:feed.data.projects.map(v=>v.id===item.id?{...v,progress:94}:v)},feed.projectLinks,base)
  assert.equal(advance.github?.choices?.[item.id].manual,94)
  assert.equal(dataSchema.parse(advance).projects.length,1)
  assert.equal(measurement({...item,details:null}).value,null)
  assert.equal(measurement({...item,details:null},{manual:0}).value,0)
  const filtered=projectGithub(base,{...catalog,projects:[{...item,fork:true}]})
  assert.equal(filtered.projectLinks.size,0)
  assert.equal(projectGithub({...base,github:{forks:true}},{...catalog,projects:[{...item,fork:true}]}).projectLinks.size,1)
})

test('real GitHub App handshake shape binds state to the owner, encrypts the key and limits every token to read access',async t=>{
  const {env,sql}=setup()
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const pem=privateKey.export({type:'pkcs1',format:'pem'}).toString()
  let calls=0,appSigned=false,authRequested=false,revoked=false
  simulated(t,(url,opts)=>{
    const auth=new Headers(opts.headers).get('Authorization')
    if(url.pathname.includes('/app-manifests/')){
      calls++
      assert.equal(auth,null)
      return Response.json({id:99,owner:{id:12},slug:'example-read-only',permissions:{metadata:'read'},pem,
        client_secret:'private-response',webhook_secret:'not-needed'})
    }
    if(url.pathname==='/users/dev/installation'){
      if(revoked)return new Response(null,{status:404})
      const token=auth!.slice(7).split('.')
      appSigned=verify('SHA256',Buffer.from(token.slice(0,2).join('.')),publicKey,Buffer.from(token[2],'base64url'))
      return Response.json({id:63,app_id:99,account:{id:12},suspended_at:null})
    }
    if(url.pathname==='/app/installations/63/access_tokens'){
      authRequested=true
      assert.deepEqual(JSON.parse(String(opts.body)),{permissions:{metadata:'read',contents:'read',issues:'read',pull_requests:'read'}})
      return Response.json({token:'one-use-value'})
    }
    if(url.pathname==='/installation/repositories'){
      assert.equal(auth,'Bearer one-use-value')
      return Response.json({repositories:[{...sample,id:34,name:'example-secret',private:true}]})
    }
    if(url.pathname==='/graphql')return Response.json({data:{user:{projectsV2:{nodes:[],pageInfo:{hasNextPage:false}}}}})
    return repoReply(url)
  })
  const state=(await (await githubAPI(request('register'),env,now)).json()).state
  const page=await githubRegistration(request(undefined,viewer,'/github/connect?state='+state),env,now+10)
  assert.match(await page.text(),/https:\/\/github.com\/settings\/apps\/new/)
  const path='/github/manifest?state='+state+'&code=tmp1234567'
  assert.equal((await githubRegistration(request(undefined,'other',path),env,now+50)).status,403)
  assert.equal((await githubRegistration(request(undefined,viewer,path),env,now+50)).headers.get('location'),'https://github.com/apps/example-read-only/installations/new')
  assert.equal((await githubRegistration(request(undefined,viewer,path),env,now+90)).headers.get('location'),'/#projects/github-error')
  assert.equal(calls,1)
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM github_apps').all()),/PRIVATE KEY|private-response|not-needed|tmp1234567/)
  const data=await response(await githubAPI(request(),env,now+100))
  assert.equal(appSigned,true)
  assert.equal(authRequested,true)
  assert.equal(data.state,'connected')
  assert.equal(data.boards,'ok')
  assert.equal(data.catalog?.projects.length,2)
  assert.doesNotMatch(JSON.stringify(data),/one-use-value|PRIVATE KEY|private-response|not-needed/)
  const check=await githubAPI(request(undefined,'','/api/github/public'),env,now+500)
  assert.equal((await check.json()).count,1)
  revoked=true
  const fallback=await response(await githubAPI(request('refresh'),env,now+90000))
  assert.equal(fallback.state,'install')
  assert.equal(fallback.catalog?.projects.length,1)
  assert.equal((await githubAPI(request('forget'),env,now+91000)).status,200)
  assert.equal(sql.prepare('SELECT count(*) AS n FROM github_apps').get()?.n,0)
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM github_catalogs').all()),/example-secret/)
})

test('refresh checks changed repositories, fetches all issue pages and avoids repeat work when nothing changed',async t=>{
  let opened=1,fetches=0
  const body='- [x] done\n- [ ] new'
  const history:string[]=[]
  simulated(t,url=>{
    fetches++
    history.push(url.pathname)
    if(url.pathname==='/users/dev/repos')return Response.json([{...sample,open_issues_count:opened}])
    if(url.pathname.endsWith('/issues')){
      if(!opened)return Response.json([])
      return url.searchParams.get('page')==='2'?Response.json([{state:'closed'}]):
        Response.json([{state:'open'}],{headers:{link:'<https://api.github.com/repos/dev/demo/issues?page=2>; rel="next"'}})
    }
    if(url.host==='raw.githubusercontent.com')return new Response(body)
    return repoReply(url)
  })
  const opts={login:'dev',id:12,now}
  const first=await readRepositories(opts)
  assert.equal(first.catalog.projects[0].details?.commits,18)
  assert.equal(first.catalog.projects[0].details?.issues?.total,2)
  assert.equal(first.catalog.projects[0].details?.issues?.done,1)
  assert.equal(fetches,4)
  const second=await readRepositories({...opts,force:true,now:now+100000,previous:first.catalog})
  assert.equal(second.catalog.limited,false)
  assert.equal(fetches,5)
  opened=0
  const third=await readRepositories({...opts,now:now+200000,previous:second.catalog})
  assert.equal(history.filter(p=>p.endsWith('/commits')).length,1)
  assert.equal(fetches,8)
  assert.equal(measurement(third.catalog.projects[0]).label,'README 任务')
  assert.equal(measurement(third.catalog.projects[0]).value,50)
})
test('rate limits keep the last successful catalog with its original timestamp, including during a manual retry',async t=>{
  const {env,sql}=setup()
  let limit=false,calls=0
  const at=Date.now()
  const until=Math.ceil(at/1000)+7200
  simulated(t,url=>{
    if(url.host!=='api.github.com')return new Response(null,{status:404})
    calls++
    return limit?new Response(null,{status:403,headers:{'X-RateLimit-Remaining':'0','X-RateLimit-Reset':String(until)}}):repoReply(url)
  })
  const ready=await response(await githubAPI(request(),env,at))
  assert.ok(ready.catalog)
  limit=true
  const limited=await response(await githubAPI(request('refresh'),env,at+300001))
  assert.equal(limited.warning,'rate')
  assert.equal(limited.retryAt,until*1000)
  assert.deepEqual(limited.catalog?.projects,ready.catalog.projects)
  assert.equal(limited.catalog?.at,ready.catalog.at)
  const count=calls
  await response(await githubAPI(request('refresh'),env,at+400001))
  assert.equal(calls,count)
  limit=false
  const recovered=await response(await githubAPI(request(),env,until*1000+100))
  assert.equal(recovered.warning,null)
  assert.equal(recovered.catalog?.at,until*1000+100)
  assert.equal(sql.prepare('SELECT lock_until FROM github_catalogs').get()?.lock_until,0)
})
test('a truncated issue list is never interpreted as a complete project and does not zero out prior data',async t=>{
  let partial=false
  simulated(t,url=>partial&&url.pathname.endsWith('/issues')?Response.json([{state:'closed'}],
    {headers:{link:'<https://api.github.com/repos/dev/demo/issues?page=2>; rel="next"'}}):repoReply(url))
  const base={login:'dev',id:12,now}
  const ready=await readRepositories(base)
  partial=true
  const limited=await readRepositories({...base,now:now+86400000,previous:ready.catalog})
  assert.equal(limited.catalog.limited,true)
  assert.equal(limited.catalog.projects[0].incomplete,true)
  assert.equal(limited.catalog.projects[0].sampledAt,now)
  assert.deepEqual(limited.catalog.projects[0].details?.issues,{done:1,total:2})
  const cold=await readRepositories(base)
  assert.equal(cold.catalog.projects[0].details?.issues,null)
  assert.equal(measurement(cold.catalog.projects[0]).value,null)
})

test('first public cache import checks the account, freshness and visibility and preserves GitHub backoff',async t=>{
  const {env,sql}=setup()
  const at=Date.now(),until=at+3600000
  let calls=0
  simulated(t,url=>{calls++;return repoReply(url)})
  const {catalog}=await readRepositories({login:'dev',id:12,now:at})
  assert.equal(calls,3)
  sql.prepare('INSERT INTO github_catalogs(scope,retry_at) VALUES(?,?)').run('gh:12:public',until)
  const encode=(data:unknown)=>gzipSync(JSON.stringify(data)).toString('base64')
  for(const v of [{...catalog,login:'someone'},{...catalog,projects:[{...catalog.projects[0],private:true}]},
      {...catalog,at:at-86400000},{...catalog,at:at+3600000},{...catalog,limited:true}]){
    env.QF_GH_INITIAL=encode(v)
    assert.equal((await response(await githubAPI(request(),env,at+1000))).catalog,null)
  }
  env.QF_GH_INITIAL=encode(catalog)
  const ready=await response(await githubAPI(request(),env,at+2000))
  assert.deepEqual(ready.catalog,catalog)
  assert.equal(ready.retryAt,until)
  assert.equal(ready.warning,'rate')
  delete env.QF_GH_INITIAL
  const retained=await response(await githubAPI(request('refresh'),env,at+3000))
  assert.deepEqual(retained.catalog,catalog)
  assert.equal(calls,3)
})

test('owner pin uses only the unique confirmed pairing at migration and survives device removal',async t=>{
  simulated(t,url=>repoReply(url))
  for(const scenario of ['verified','unconfirmed','none','multiple']){
    const {env,sql}=setup()
    const add=sql.prepare('INSERT INTO quota_feeds(owner,device,paired_at,received_at) VALUES(?,?,?,?)')
    if(scenario!=='none')add.run(viewer,'first',now,scenario==='unconfirmed'?0:now)
    if(scenario==='multiple')add.run('other','second',now,now)
    sql.exec(readFileSync('drizzle/0003_github_owner.sql','utf8'))
    env.QF_GH_VIEWER='paired-owner:v1'
    sql.exec('DELETE FROM quota_feeds')
    add.run('new','after',now,now)
    for(const identity of ['new','other','']){
      assert.equal((await githubAPI(request(undefined,identity),env,now)).status,401)
      assert.equal((await githubAPI(request('register',identity),env,now)).status,401)
    }
    if(scenario==='verified'){
      const result=await response(await githubAPI(request(),env,now))
      assert.equal(result.canInstall,true)
      assert.equal(result.catalog?.projects.length,1)
      const nonce=(await (await githubAPI(request('register'),env,now)).json()).state
      const url='/github/connect?state='+nonce
      assert.equal((await githubRegistration(request(undefined,viewer,url),env,now)).status,200)
      assert.equal((await githubRegistration(request(undefined,'new',url),env,now)).status,403)
    }else assert.equal((await githubAPI(request(),env,now)).status,401)
    sql.close()
  }
})

test('a rate-limited manifest exchange can resume once without saving or echoing the temporary code',async t=>{
  const {env,sql}=setup()
  const at=Date.now()
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const pem=privateKey.export({type:'pkcs1',format:'pem'}).toString()
  let calls=0
  simulated(t,()=>{
    if(!calls++)return new Response(null,{status:429,headers:{'retry-after':'300'}})
    return Response.json({id:99,owner:{id:12},slug:'quota-test',permissions:{metadata:'read'},pem})
  })
  const {state}=await (await githubAPI(request('register'),env,at)).json()
  const path='/github/manifest?state='+state+'&code=unique_temporary_code'
  const page=await githubRegistration(request(undefined,viewer,path),env,at+1)
  assert.ok(Number(page.headers.get('Retry-After'))>=300)
  assert.equal(page.headers.get('Referrer-Policy'),'no-referrer')
  assert.doesNotMatch(await page.text(),/unique_temporary_code/)
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM github_apps').all()),/unique_temporary_code/)
  const retry=await githubRegistration(request(undefined,viewer,path),env,at+305000)
  assert.equal(retry.headers.get('Location'),'https://github.com/apps/quota-test/installations/new')
  const duplicate=await githubRegistration(request(undefined,viewer,path),env,at+306000)
  assert.equal(duplicate.headers.get('Location'),'/#projects/github-error')
  assert.equal(calls,2)
})

test('a first installation with a temporarily unavailable API keeps the shared catalog and never imports private data into it',async t=>{
  const {env,sql}=setup()
  simulated(t,url=>repoReply(url))
  const ready=await response(await githubAPI(request(),env,now))
  sql.prepare('INSERT INTO github_apps(owner,slug,sealed) VALUES(?,?,?)').run(viewer,'pending-app','unavailable')
  const r=await response(await githubAPI(request(),env,now+10))
  assert.equal(r.state,'unavailable')
  assert.equal(r.warning,'offline')
  assert.deepEqual(r.catalog,ready.catalog)
  assert.equal(r.installUrl,'https://github.com/apps/pending-app/installations/new')
  assert.equal(sql.prepare("SELECT count(*) AS n FROM github_catalogs WHERE scope='gh:12:public'").get()?.n,1)
})

const testAtom=(keys:string[],when:number)=>'<feed xmlns="http://www.w3.org/2005/Atom"><id>tag:github.com,2008:/dev/demo/commits/'+keys[0]+'</id>'+
  keys.map(sha=>'<entry><id>tag:github.com,2008:Grit::Commit/'+sha+'</id><updated>'+new Date(when).toISOString()+'</updated><content type="html">ignored</content></entry>').join('')+'</feed>'

test('public commit feeds update activity during REST backoff without guessing an all-time count or altering task timestamps',async t=>{
  const {env,sql}=setup()
  const at=Date.now(),first='a'.repeat(40),latest='c'.repeat(40),until=at+3600000
  const keys=[latest,'b'.repeat(40),first]
  const xml=testAtom(keys,at+50000)
  let feedCalls=0,apiCalls=0
  simulated(t,(url,opts)=>{
    if(url.host==='github.com'){
      assert.equal(url.pathname,'/dev/demo/commits/HEAD.atom')
      assert.equal(opts.credentials,'omit')
      assert.equal(new Headers(opts.headers).has('Authorization'),false)
      assert.equal(opts.redirect,'error')
      feedCalls++
      return new Response(xml,{headers:{'Content-Type':'application/atom+xml; charset=utf-8'}})
    }
    apiCalls++
    return repoReply(url)
  })
  const original=(await response(await githubAPI(request(),env,at))).catalog!
  const item=original.projects[0]
  assert.deepEqual(branchFeed(xml,'dev',item),{sha:latest,commitAt:at+50000,after:2})
  assert.equal(branchFeed(xml,'other',item),null)
  assert.equal(branchFeed(xml,'dev',{...item,private:true}),null)
  assert.equal(branchFeed('<!DOCTYPE feed>'+xml,'dev',item),null)
  assert.equal(branchFeed(testAtom([latest],at+50000),'dev',item)?.after,null)
  assert.equal(branchFeed(xml.replace(latest,'invalid'),'dev',item),null)
  sql.prepare('UPDATE github_catalogs SET retry_at=?').run(until)
  const catalog=(await response(await githubAPI(request(),env,at+600000))).catalog!
  assert.equal(catalog.feed?.read,1)
  assert.equal(catalog.at,original.at)
  assert.equal(catalog.projects[0].recent?.after,2)
  assert.equal(catalog.projects[0].recent?.sha,latest)
  assert.equal(catalog.projects[0].details?.commits,18)
  assert.equal(catalog.projects[0].details?.sha,first)
  assert.equal(measurement(catalog.projects[0]).automatic,50)
  assert.equal(measurement(catalog.projects[0],{manual:24}).value,24)
  const {data}=projectGithub(emptyLedger(),catalog)
  assert.equal(data.projects[0].updatedAt,at+50000)
  await response(await githubAPI(request(),env,at+610000))
  assert.equal(feedCalls,1)
  assert.equal(apiCalls,3)
  assert.equal(sql.prepare('SELECT retry_at FROM github_catalogs').get()?.retry_at,until)
  const back=await response(await githubAPI(request(),env,until+500))
  assert.equal(back.catalog?.projects[0].recent,undefined)
  assert.equal(back.warning,null)
})
test('public feed reads no private URLs, pins the README to the new commit, and counts checkboxes only',async t=>{
  const latest='f'.repeat(40)
  const seen:string[]=[]
  simulated(t,(url,opts)=>{
    if(url.host==='api.github.com')return repoReply(url)
    seen.push(url.pathname)
    assert.equal(opts.credentials,'omit')
    if(url.host==='github.com')return new Response(testAtom([latest],now+300000),{headers:{'Content-Type':'application/atom+xml'}})
    return new Response('- [x] shipped\n- [x] done\n- [ ] later')
  })
  const {catalog}=await readRepositories({login:'dev',id:12,now})
  const p=catalog.projects[0]
  p.details!.issues={done:0,total:0}
  const next=await readPublicActivity({...catalog,projects:[p,{...p,id:'gh_r_999',private:true,name:'never-transmit'}]},now+400000)
  assert.deepEqual(seen,['/dev/demo/commits/HEAD.atom','/dev/demo/'+latest+'/README.md'])
  assert.equal(measurement(next.projects[0]).automatic,67)
  assert.equal(measurement(next.projects[0]).label,'README 任务')
  assert.equal(measurement(p).value,null)
  assert.equal(next.projects[1].recent,undefined)
})
