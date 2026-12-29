import {test,expect,type Page,type Route} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {build} from 'esbuild'
import {ledgerAPI,type Database} from '../worker/api'
import {liveAPI} from '../worker/live'
import {desktopResponse} from '../worker/desktop'
import type {QuotaReport} from '../src/core/live'

test.use({serviceWorkers:'block'})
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
  const push=(report:QuotaReport)=>send({action:'push',device,report})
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

test('private data replaces the demo, separates model groups and saves sessions without debiting again',async({page},info)=>{
  const serviceApi=await service()
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await serviceApi.pair()
  await serviceApi.push(readings())
  await serviceApi.attach(page)
  await page.goto('./')
  await expect(button(page,'我的空间')).toBeVisible()
  await expect(page.locator('.live-card')).toHaveCount(2)
  await expect(page.locator('.hero-number')).toHaveText('55%')
  await expect(page.locator('.live-codex')).toContainText('已用 18%')
  await expect(page.locator('.live-codex')).toContainText('剩余 41%')
  await expect(page.locator('.live-gemini')).toContainText('剩余 68.5%')
  await expect(page.locator('.live-gemini')).not.toContainText('98%')
  await expect(page.locator('.advice')).toContainText('Codex')
  await fit(page)
  await capture(page,info.project.name+'-live')
  if(info.project.name==='iphone'){
    const visible=await page.evaluate(()=>document.querySelector('.live-gemini')!.getBoundingClientRect().bottom<=document.querySelector('.bottom-nav')!.getBoundingClientRect().top)
    expect(visible,'both main quota cards fit above the mobile dock').toBe(true)
  }
  await button(page,'Google AI 自动额度详情').click()
  await expect(dialog(page)).toContainText('第三方模型')
  await expect(dialog(page)).toContainText('剩余 98%')
  await fit(page)
  await capture(page,info.project.name+'-live-detail')
  await button(page,'关闭').click()
  await button(page,'Codex 自动额度详情').click()
  await expect(dialog(page)).toContainText('2 张')
  await dialog(page).getByRole('button',{name:'记录会话'}).click()
  await expect(dialog(page)).toContainText('不会重复扣减额度')
  await expect(dialog(page).getByLabel(/本次消耗/)).toHaveCount(0)
  await dialog(page).getByLabel('会话标题').fill('额度同步测试')
  await button(page,'保存会话').click()
  await expect(page.locator('.session-title').first()).toContainText('额度同步测试')
  await expect(page.locator('.hero-number')).toHaveText('55%')
  await expect.poll(()=>serviceApi.sqlite.prepare('SELECT COUNT(*) AS n FROM ledgers').get()?.n).toBe(1)
  const ledger=JSON.parse(String(serviceApi.sqlite.prepare('SELECT document FROM ledgers').get()!.document))
  expect(ledger.subs).toEqual([])
  expect(ledger.sessions[0].amounts).toEqual([])
  expect(ledger.sessions[0].subName).toBe('Codex')
  await button(page,'Codex 自动额度详情').click()
  await button(page,'套餐与费用').click()
  await dialog(page).getByLabel('套餐名称').fill('Pro')
  await dialog(page).getByRole('textbox',{name:'订阅费用'}).fill('240')
  await dialog(page).getByLabel('计费周期').selectOption('year')
  await button(page,'保存资料').click()
  await expect(page.locator('.live-codex')).toContainText('Pro')
  await expect.poll(()=>serviceApi.sqlite.prepare('SELECT revision FROM ledgers').get()?.revision).toBe(2)
  await button(page,'订阅').click()
  await expect(page.locator('.statline .amount')).toContainText('20.00 USD')
  await fit(page)
  await page.getByRole('searchbox').fill('Google')
  await expect(page.locator('.live-card')).toHaveCount(1)
  await button(page,'总览').click()
  if(info.project.name==='chromium'){
    await expect(page.locator('.toast.visible')).toHaveCount(0)
    for(const [width,height] of [[320,568],[375,667],[390,664],[390,844],[430,932]]){
      await page.setViewportSize({width,height})
      await fit(page)
      const bounds=await page.evaluate(()=>({
        last:document.querySelector('.live-gemini')!.getBoundingClientRect().bottom,
        dock:document.querySelector('.bottom-nav')!.getBoundingClientRect().top,
      }))
      expect(bounds.last,'the two subscriptions fit at '+width+' × '+height).toBeLessThanOrEqual(bounds.dock)
      if(width===320||height===844)await capture(page,'first-screen-'+width+'-'+height)
    }
    for(const width of [320,375,390,430,600,745,768,820,950,1024,1200,1366,1600]){
      await page.setViewportSize({width,height:900})
      await fit(page)
      if([320,390,820].includes(width))await capture(page,'live-width-'+width)
    }
  }
  await button(page,'自动同步设置').click()
  await button(page,'断开电脑').click()
  await button(page,'断开并清除').click()
  await expect(page.locator('.live-card')).toHaveCount(0)
  await expect(page.locator('.session-title').first()).toContainText('额度同步测试')
  expect((await serviceApi.send()).feed).toBeNull()
  expect(errors).toEqual([])
})

test('opening, asking for a fresh sample and resuming from offline distinguish missing or stale data from zero',async({page})=>{
  const s=await service()
  await s.pair()
  const next=readings()
  await s.push(next)
  s.state.now+=5000
  await s.attach(page)
  await page.goto('./')
  await expect(page.locator('.hero-number')).toHaveText('55%')
  s.state.now+=16000
  await button(page,'刷新额度').click()
  await expect.poll(()=>s.state.refreshes).toBe(1)
  await expect(page.locator('.feed-status')).toContainText('已请求电脑刷新')
  s.state.now+=10000
  next.codex.windows[0].left=0
  next.gemini={status:'login',windows:[],allowed:null,resetCredits:null}
  await s.push(next)
  await expect(page.locator('.hero-number')).toHaveText('0%',{timeout:10000})
  await expect(page.locator('.live-gemini')).toContainText('重新登录')
  await expect(page.locator('.live-gemini')).toContainText('上次剩余 68.5%')
  await expect(page.locator('.live-codex')).toContainText('剩余 0%')
  s.state.offline=true
  await page.reload()
  await expect(page.locator('.live-gemini')).toContainText('上次剩余')
  await expect(page.locator('.hero-number')).toHaveText('—')
  s.state.offline=false
  s.state.now+=5*60000
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await expect.poll(()=>s.state.refreshes).toBe(2)
  await expect(page.locator('.live-codex')).toContainText('读数已过期')
  await expect(page.locator('.hero-number')).toHaveText('—')
  s.state.now+=5000
  await s.push(readings())
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
  await expect(page.locator('.hero-number')).toHaveText('55%',{timeout:10000})
})

test('a new private installation can connect via the real pairing page and desktop client',async({page,browser,baseURL},info)=>{
  const s=await service()
  await s.attach(page)
  await page.goto('./')
  await expect(button(page,'我的空间')).toBeVisible()
  await expect(page.locator('.hero-number')).toHaveCount(0)
  await capture(page,info.project.name+'-welcome')
  await page.locator('.setup-invite').click()
  await expect(dialog(page)).toContainText('Antigravity CLI')
  await expect(dialog(page).getByLabel('私密版地址')).toHaveValue(new URL(baseURL!).origin)
  await expect(dialog(page).getByRole('link',{name:/下载 Windows/})).toHaveAttribute('href',/github.com\/troyremix\/quota-flow\/releases\/latest/)
  await fit(page)
  await capture(page,info.project.name+'-connect')
  const desktop=await browser.newPage({viewport:{width:590,height:570},serviceWorkers:'block'})
  try{
    await s.attach(desktop)
    const js=await build({entryPoints:['worker/desktop-client.ts'],write:false,bundle:true,platform:'browser',format:'iife',target:'es2020',minify:true})
    await desktop.route('**/desktop',async route=>{
      const res=desktopResponse('/desktop')
      await route.fulfill({headers:Object.fromEntries(res.headers),body:await res.text()})
    })
    await desktop.route('**/desktop.js',route=>route.fulfill({contentType:'text/javascript',body:js.outputFiles[0].text}))
    await desktop.route('**/icons/quota.svg',async route=>route.fulfill({contentType:'image/svg+xml',body:await readFile('public/icons/quota.svg')}))
    await desktop.addInitScript(({device,report})=>{
      const realNow=Date.now.bind(Date)
      let advance=0
      Date.now=()=>realNow()+advance
      const target=new EventTarget()
      Object.defineProperty(window,'testTick',{value:()=>{
        advance+=21000
        report.codex.windows[0].left=31
        target.dispatchEvent(new MessageEvent('message',{data:{type:'tick',device}}))
      }})
      const webview=Object.assign(target,{postMessage:(command:string)=>{
        const msg=command==='ready'?{device,type:'tick'}:command==='collect'?{device,type:'result',report}:null
        if(msg)setTimeout(()=>target.dispatchEvent(new MessageEvent('message',{data:msg})),25)
      }})
      const obj=window as Window & {chrome?:{webview?:unknown}}
      if(!obj.chrome)Object.defineProperty(window,'chrome',{value:{}})
      Object.defineProperty(obj.chrome!,'webview',{value:webview})
    },{device,report:readings()})
    await desktop.goto(new URL('/desktop',baseURL!).href)
    await button(desktop,'连接这台电脑').click()
    await expect(desktop.locator('#codex-badge')).toContainText('已同步')
    await expect(desktop.locator('#gemini-badge')).toContainText('已同步')
    if(info.project.name==='chromium')await capture(desktop,'windows-webview')
    await button(page,'检查连接').click()
    await expect(dialog(page)).toContainText('我的电脑')
    await dialog(page).getByRole('button',{name:'完成'}).click()
    await expect(page.locator('.live-codex')).toContainText('剩余 82%')
    await expect(page.locator('.live-gemini')).toContainText('剩余 68.5%')
    s.state.now+=21000
    await button(page,'刷新额度').click()
    await expect(page.locator('.feed-status')).toContainText('已请求电脑刷新')
    await desktop.evaluate(()=>(window as Window & {testTick?:()=>void}).testTick?.())
    await expect(desktop.locator('#codex-text')).toContainText('剩 31%')
    await expect(page.locator('.live-codex')).toContainText('剩余 31%',{timeout:10000})
  }finally{await desktop.close()}
})

test('public app never probes for private readings or displays the destination',async({page})=>{
  const requests:string[]=[]
  page.on('request',r=>{if(r.url().includes('/api/'))requests.push(r.url())})
  await page.goto('./')
  await button(page,'设置').click()
  await dialog(page).getByRole('button',{name:/自动同步/}).click()
  await expect(dialog(page)).toContainText('GitHub Pages')
  await expect(dialog(page).getByLabel('私密版地址')).toHaveCount(0)
  expect(requests).toEqual([])
})

test('the last confirmed reading paints immediately while a slow wake-up request is pending',async({page})=>{
  const s=await service()
  await s.pair()
  await s.push(readings())
  s.state.now+=20000
  await s.attach(page)
  let release!:()=>void
  const wait=new Promise<void>(resolve=>{release=resolve})
  let blocked=false
  await page.route('**/api/live',async route=>{
    if(route.request().method()==='POST'){
      blocked=true
      await wait
    }
    await route.fallback()
  })
  try{
    await page.goto('./')
    await expect.poll(()=>blocked).toBe(true)
    expect(s.state.refreshes).toBe(0)
    await expect(page.locator('.live-codex')).toContainText('剩余 82%')
    await expect(page.locator('.live-gemini')).toContainText('剩余 68.5%')
    await expect(page.locator('.hero-number')).toHaveText('55%')
  }finally{release()}
  await expect.poll(()=>s.state.refreshes).toBe(1)
})

test('paired Windows failures show a repair path and recover each client independently',async({page})=>{
  const s=await service()
  await s.pair()
  const data=readings()
  data.codex={status:'failed',windows:[],resetCredits:null,allowed:null}
  data.gemini={status:'missing',windows:[],resetCredits:null,allowed:null}
  await s.push(data)
  await s.attach(page)
  await page.goto('./')
  await expect(page.locator('.feed-status')).toContainText('读取失败')
  await expect(page.locator('.live-gemini')).toContainText('未找到')
  await expect(page.locator('.hero-number')).toHaveText('—')
  await button(page,'自动同步设置').click()
  await expect(dialog(page).getByRole('link',{name:'下载 Windows 修复版'})).toHaveAttribute('href',/QuotaFlowSetup\.exe$/)
  await fit(page)
  await button(page,'完成').click()
  s.state.now+=9000
  data.codex=readings().codex
  data.gemini.status='network'
  await s.push(data)
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
  await expect(page.locator('.live-codex')).toContainText('剩余 82%')
  await expect(page.locator('.live-gemini')).toContainText('无法连接额度服务')
  await expect(page.locator('.hero-number')).toHaveText('41%')
  s.state.now+=9000
  await s.push(readings())
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
  await expect(page.locator('.hero-number')).toHaveText('55%')
  await expect(page.locator('.feed-status')).toContainText('Windows 已连接')
})

test('weekly-only Codex and full Gemini show correct labels and only confirmed calendar times',async({page},info)=>{
  const s=await service()
  const data=readings(s.state.now)
  data.codex.windows=[{...data.codex.windows[1],id:'primary'}]
  data.gemini.windows=data.gemini.windows.map(w=>({...w,left:100,
    next:w.group==='gemini'?s.state.now+w.minutes!*60000-1800:null}))
  await s.pair()
  await s.push(data)
  await s.attach(page)
  await page.goto('./')
  await expect(page.locator('.live-codex .live-lane')).toHaveCount(1)
  await expect(page.locator('.live-codex')).toContainText('每周')
  await expect(page.locator('.live-codex')).not.toContainText('5 小时')
  await expect(page.locator('.live-gemini .lane-reset').filter({hasText:'预计'})).toHaveCount(2)
  await expect(page.locator('.timeline button')).toHaveCount(1)
  await expect(page.locator('.timeline')).toContainText('Codex')
  await fit(page)
  await capture(page,info.project.name+'-weekly')
  await button(page,'Google AI 自动额度详情').click()
  await expect(dialog(page)).toContainText('预计重置时间可能随查询向后移动')
  await expect(dialog(page)).toContainText('未提供重置时间')
  await expect(dialog(page)).not.toContainText('后重置')
  await fit(page)
  await button(page,'关闭').click()
  await page.locator('.reset-preview .view-all').click()
  await expect(dialog(page)).toContainText('Codex')
  await expect(dialog(page)).not.toContainText('Google AI')
})

test('reset dates group adjacent readings cleanly across days and preserve aligned provider panels',async({page},info)=>{
  const s=await service()
  // The same two services have a different number of windows. The three
  // deadlines are spread over two local calendar days.
  s.state.now=Date.parse('2026-06-15T01:00:00Z')
  const data=readings(s.state.now)
  data.codex.windows=[{...data.codex.windows[1],id:'primary',left:64,next:s.state.now+6*86400000}]
  data.gemini.windows[1].next=s.state.now+6*86400000+3600000
  data.gemini.windows[2].next=null
  await s.pair()
  await s.push(data)
  await s.attach(page)
  if(info.project.name==='iphone')await page.setViewportSize({width:393,height:852})
  await page.goto('./')
  await expect(page.locator('.schedule-day')).toHaveCount(2)
  await expect(page.locator('.schedule-day').last().getByRole('button')).toHaveCount(2)
  await expect(page.locator('.timeline time')).toHaveText(['11:20','09:00','10:00'])
  await expect(page.locator('.timeline .schedule-date')).toHaveText(['今天','6/21'])
  await expect(page.locator('.hero-number')).toHaveText('66%')
  await expect(button(page,'平均剩余额度的计算方式')).toHaveAccessibleDescription('66%')
  await expect(button(page,'Google AI 自动额度详情')).toHaveAccessibleDescription(/剩余\s*68\.5%/)
  await expect(page.locator('.advice-body')).toContainText('68.5%')
  await expect(page.locator('.live-gemini .bar').first()).toHaveAttribute('aria-valuenow','68.5')
  await fit(page)
  await capture(page,info.project.name+'-overview')
  const measure=()=>page.evaluate(()=>{
    const boxes=(selector:string)=>[...document.querySelectorAll(selector)].map(el=>el.getBoundingClientRect())
    const clocks=boxes('.timeline time')
    const [a,b]=boxes('.overview .live-lanes')
    const cards=boxes('.overview .live-card')
    const dock=boxes('.bottom-nav')[0]
    return {
      align:Math.max(...clocks.map(c=>c.left))-Math.min(...clocks.map(c=>c.left)),
      width:Math.abs(a.width-b.width),
      clear:clocks.every((box,i)=>i===0||box.top>clocks[i-1].bottom),
      visible:!dock.height||cards.every(c=>c.bottom<=dock.top),
    }
  })
  const dimensions=await measure()
  expect(dimensions.align).toBeLessThanOrEqual(1)
  expect(dimensions.width).toBeLessThanOrEqual(1)
  expect(dimensions.clear).toBe(true)
  expect(dimensions.visible).toBe(true)
  if(info.project.name==='iphone'){
    // WebKit's headless viewport has no hardware cutout or home indicator.
    for(const [width,height,top,bottom] of [[393,852,59,34],[375,812,44,34],[390,664,0,34],[320,568,20,0]]){
      await page.setViewportSize({width,height})
      const safe=await page.addStyleTag({content:':root{--safe-top:'+top+'px;--safe-bottom:'+bottom+'px}'})
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
      await fit(page)
      expect((await measure()).visible,'home indicator at '+width+'x'+height).toBe(true)
      await safe.evaluate(el=>{el.parentNode?.removeChild(el)})
    }
    await page.setViewportSize({width:393,height:852})
  }
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
  await expect(page.locator('.summary')).toHaveCSS('background-color','rgb(28, 29, 32)')
  await fit(page)
  await capture(page,info.project.name+'-dark')
  await page.locator('.timeline button').last().click()
  await expect(dialog(page)).toContainText('Google AI')
  await fit(page)
  await button(page,'关闭').click()
  await page.locator('.reset-preview .view-all').click()
  await expect(dialog(page).locator('.reset-line')).toHaveCount(3)
  await fit(page)
  await expect(dialog(page).locator('.reset-line').first()).toContainText('剩余 68.5%')
  await capture(page,info.project.name+'-dark-calendar')
  if(info.project.name!=='chromium'){
    await button(page,'关闭').click()
    const sizes=info.project.name==='iphone'?[{width:667,height:375},{width:844,height:390}]:[{width:1080,height:810}]
    for(const size of sizes){
      await page.setViewportSize(size)
      if(size.width===844)await page.addStyleTag({content:':root{--safe-left:47px;--safe-right:47px;--safe-bottom:21px}'})
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
      await fit(page)
      expect((await measure()).visible).toBe(true)
      await expect(page.locator('.live-codex')).toBeInViewport({ratio:0.99})
      await expect(page.locator('.live-gemini')).toBeInViewport({ratio:0.99})
      await capture(page,info.project.name+'-landscape'+(size.width===667?'-small':''))
    }
    await button(page,'Codex 自动额度详情').click()
    await expect(dialog(page)).toContainText('每周')
    await fit(page)
  }
})
