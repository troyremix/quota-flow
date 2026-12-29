import {expect,type Page,type Route} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {ledgerAPI,type Database} from '../worker/api'
import {liveAPI} from '../worker/live'
import type {Extra,ModelItem} from '../src/core/telemetry'
import type {QuotaReport} from '../src/core/live'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const dialog=(page:Page)=>page.getByRole('dialog')
const device='b'.repeat(32)
const base=Date.now()
function readings(at=base):QuotaReport{
  return {
    codex:{status:'ok',allowed:true,resetCredits:2,windows:[
      {group:'codex',id:'primary',minutes:300,amount:null,left:82,next:at+62*60000},
      {group:'codex',id:'secondary',minutes:10080,amount:null,left:41,next:at+51*3600000}]},
    gemini:{status:'ok',allowed:null,resetCredits:null,windows:[
      {group:'gemini',id:'m300',minutes:300,amount:null,left:68.5,next:at+140*60000},
      {group:'gemini',id:'m10080',minutes:10080,amount:null,left:75,next:at+82*3600000},
      {group:'third-party',id:'m300',minutes:300,amount:null,left:98,next:at+36*60000}]}
  }
}
const model=(id:string,name:string,efforts:string[]=[]):ModelItem=>({id,name,efforts,primary:false})
function discover(now:number,newModel=false):Extra{
  return {version:2,auto:true,codex:{
    catalog:{status:'ok',items:[
      ...(newModel?[model('gpt-next-mini','GPT Next mini',['low','medium','high'])]:[]),
      model('gpt-default','GPT Default'),model('gpt-codex','GPT Codex'),
    ]},activity:{status:'ok',entries:[{key:'f'.repeat(32),at:now-2000}]}},
    gemini:{catalog:{status:'ok',items:[
      ...['Low','Medium','High','XHigh'].map(level=>model('gemini-4-neon-'+level.toLowerCase(),'Gemini Neon ('+level+')')),
      model('gemini-carbon-high','Gemini Carbon (High)'),
    ]},activity:{status:'ok',entries:[]}}}
}
async function service(){
  const sqlite=new DatabaseSync(':memory:')
  for(const sql of ['0000_ledgers','0001_quota_feeds'])sqlite.exec(await readFile('drizzle/'+sql+'.sql','utf8'))
  const db={prepare(query:string){
    const stmt=sqlite.prepare(query)
    return {bind(...args:(string|number)[]){
      return {first:()=>stmt.get(...args)??null,run:()=>({meta:{changes:stmt.run(...args).changes}})}
    }}
  }} as unknown as Database
  const origin='https://isolated.test'
  const state={now:Date.now(),offline:false,refreshes:0}
  const send=async (body?:unknown)=>{
    const res=await liveAPI(new Request(origin+'/api/live',{method:body?'POST':'GET',
      body:body?JSON.stringify(body):undefined,headers:{'oai-authenticated-user-id':'owner',Origin:origin,
      'X-QuotaFlow':'1','Content-Type':'application/json'}}),db,state.now)
    expect(res.ok).toBe(true)
    return res.json()
  }
  const api=async (route:Route)=>{
    if(state.offline)return route.abort()
    const req=route.request()
    const headers=await req.allHeaders()
    const request=new Request(req.url(),{method:req.method(),headers:{...headers,'oai-authenticated-user-id':'owner'},body:req.postData()})
    if(req.postData()?.includes('"action":"refresh"'))state.refreshes++
    const res=req.url().includes('/api/live')?await liveAPI(request,db,state.now):await ledgerAPI(request,db)
    await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()})
  }
  const attach=async (p:Page)=>{
    await p.route('**/api/*',api)
    await p.route('**/quota-flow/',async route=>{
      const response=await route.fetch()
      const html=await response.text()
      await route.fulfill({response,body:html.replace('<head>','<head><meta name="quotaflow-sync" content="account">')})
    })
  }
  const pair=()=>send({action:'pair',device,previous:null})
  const push=(report:QuotaReport,extra?:Extra)=>send({action:'push',device,report,extra})
  return {db,sqlite,state,send,pair,push,attach}
}
async function fit(page:Page){
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1)
  if(await dialog(page).count())expect(await dialog(page).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
}
async function capture(p:Page,label:string){
  await mkdir('artifacts',{recursive:true})
  await p.evaluate(()=>document.fonts.ready)
  await p.screenshot({path:'artifacts/'+label+'.png',scale:'css',animations:'disabled'})
}

export {button,dialog,device,readings,service,fit,capture,discover}
