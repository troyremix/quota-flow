import {test,expect,type Page} from '@playwright/test'
import {button,capture,dialog,discover,fit,readings,service} from './live-service'
import {readFileSync} from 'node:fs'
import {boardsSchema,boardURL} from '../src/core/benchmarks'

test.use({serviceWorkers:'block'})
const snapshot=boardsSchema.parse(JSON.parse(readFileSync('src/core/scoreSnapshot.json','utf8')))
async function layout(page:Page){
  await fit(page)
  const over=await page.locator('.sheet-body,.sheet-head,.score-row,.input-modes,.score-hero,.score-method,.model-tools').evaluateAll(
    els=>els.filter(el=>el.scrollWidth-el.clientWidth>1).map(el=>el.className))
  expect(over).toEqual([])
}
const primary='GPT-6.3 Astra'
test('published scores are opt-in and show the same sourced results via home, list and gallery',async({page},info)=>{
  test.setTimeout(105000)
  if(info.project.name==='iphone')await page.setViewportSize({width:393,height:852})
  const calls:string[]=[]
  page.on('request',r=>{if(/\/api\/benchmarks|arena\.ai|tbench\.ai/.test(r.url()))calls.push(r.url())})
  await page.goto('./')
  const sheet=dialog(page)
  const hero=sheet.locator('.score-hero')
  const menu=button(page,'Codex 可选模型')
  const score=snapshot.find(b=>b.category==='text')!
  const item=score.rows.find(r=>r.id==='gpt-6.3-astra')!
  const home=page.locator('.model-feature').filter({hasText:primary}).first()
  await expect(home).toBeVisible()
  await expect(page.locator('.model-scores')).toHaveCount(0)
  await home.click()
  await expect(hero).toHaveAttribute('href',boardURL('text'))
  await expect(hero).toContainText(Math.round(item.score).toLocaleString('en-US'))
  await expect(hero.locator('.score-rank b')).toHaveText('#'+item.rank)
  await expect(hero).toContainText('/ '+score.total)
  const heroText=await hero.innerText()
  await expect(sheet.locator('.input-modes li')).toHaveText(['文本','图像','音频'])
  await expect(sheet.locator('.model-tools')).toContainText('视频理解')
  await expect(sheet.locator('.score-cap a')).toHaveAttribute('href',/openai.com\/api\/docs\/models\/gpt-6.3-astra$/)
  await expect(sheet.locator('.topic-coding')).toHaveAttribute('href',boardURL('coding'))
  await expect(sheet.locator('.topic-terminal')).toContainText(/%/)
  await expect(sheet.locator('.topic-terminal')).toContainText('Codex')
  await expect(sheet.locator('.topic-terminal')).toHaveAttribute('href',boardURL('terminal'))
  await sheet.locator('.score-hero img').evaluate(e=>(e as HTMLImageElement).decode())
  await layout(page)
  await capture(page,info.project.name+'-score-astra')
  await sheet.locator('.score-method summary').click()
  await expect(sheet.locator('.score-method')).toContainText('排名范围')
  await expect(sheet.locator('.score-method section').first()).toContainText('区间')
  await layout(page)
  await button(page,'关闭').click()
  await menu.click()
  await expect(sheet.locator('.model-scores')).toHaveCount(0)
  await sheet.locator('.model-name').filter({hasText:primary}).click()
  expect(await hero.innerText()).toBe(heroText)
  await button(page,'返回').click()
  await button(page,'切换到画廊').click()
  await button(page,primary).click()
  expect(await hero.innerText()).toBe(heroText)
  await button(page,'返回').click()
  await button(page,'Antigravity').click()
  await button(page,'Gemini Neon XHigh').click()
  await expect(sheet.locator('.input-modes li')).toHaveText(['文本','图像','音频','视频','文档'])
  await expect(sheet.locator('.topic-terminal')).toContainText('Antigravity CLI')
  await expect(sheet.locator('.model-id.chosen code')).toHaveText('gemini-4-neon-xhigh')
  await expect(sheet.locator('.score-note')).toHaveCount(0)
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
  await sheet.locator('.score-hero img').evaluate(e=>(e as HTMLImageElement).decode())
  await layout(page)
  await capture(page,info.project.name+'-score-neon')
  if(info.project.name==='iphone'){
    for(const [width,height] of [[320,568],[375,667],[430,932],[852,393]]){
      await page.setViewportSize({width,height})
      await layout(page)
    }
    await page.setViewportSize({width:393,height:852})
  }
  await button(page,'返回').click()
  await button(page,'Gemini Neon Low').click()
  await expect(sheet.locator('.score-note')).toContainText('Low')
  await expect(sheet.locator('.score-hero')).toContainText('XHigh')
  await expect(sheet.locator('.model-id.chosen code')).toHaveText('gemini-4-neon-low')
  expect(calls).toEqual([])
})
test('private details load one generic bundle, cache it on failure and never borrow a similar version',async({page})=>{
  const s=await service()
  await s.pair()
  const extra=discover(s.state.now)
  const model={id:'gpt-6.3-astra',name:'GPT-6.3-Astra',efforts:['max'],primary:true}
  extra.codex.catalog!.items=[model,{...model,id:'gpt-6.3-astra-pro',name:'GPT-6.3-Astra Pro',primary:false}]
  await s.push(readings(s.state.now),extra)
  await s.attach(page)
  const calls:string[]=[]
  const board=structuredClone(snapshot.find(b=>b.category==='text')!)
  board.rows.find(r=>r.id===model.id)!.score=1789.6
  await page.route('**/api/benchmarks**',route=>{
    calls.push(route.request().url())
    if(calls.length>1)return route.abort()
    return route.fulfill({json:[board]})
  })
  await page.goto('./')
  const quick=page.locator('.live-codex .model-feature')
  await expect(quick).toHaveCount(2)
  expect(calls).toEqual([])
  await quick.last().click()
  await expect(dialog(page).locator('.score-note')).toContainText('暂未匹配')
  await expect(dialog(page).locator('.score-hero')).toHaveCount(0)
  await expect.poll(()=>calls.length).toBe(1)
  await button(page,'关闭').click()
  await quick.first().click()
  const hero=dialog(page).locator('.score-hero')
  await expect(hero).toContainText('1,790')
  await expect(dialog(page).locator('.topic-coding')).toHaveCount(1)
  await button(page,'置顶到首页').click()
  await expect(button(page,'取消首页置顶')).toBeVisible()
  await expect.poll(()=>String(s.sqlite.prepare('SELECT document FROM ledgers').get()?.document)).toContain('gpt-6.3-astra')
  expect(String(s.sqlite.prepare('SELECT document FROM ledgers').get()?.document)).not.toMatch(/votes|samples|1789/)
  await page.reload()
  await quick.first().click()
  await expect(hero).toContainText('1,790')
  await expect.poll(()=>calls.length).toBe(2)
  expect(calls.every(url=>url.endsWith('/api/benchmarks'))).toBe(true)
})

test('newly detected families get exact scores and capabilities independently, with live and offline updates',async({page},info)=>{
  const s=await service()
  await s.pair()
  const extra=discover(s.state.now)
  const id='gpt-9.7-quartz',gem='gemini-9-comet'
  const model={id,name:'GPT-9.7 Quartz',primary:true,efforts:['max']}
  extra.codex.catalog!.items=[model,{...model,id:id+'-pro',name:model.name+' Pro',primary:false}]
  extra.gemini.catalog!.items=[{id:gem+'-high',name:'Gemini Comet (High)',primary:true,efforts:[]}]
  await s.push(readings(s.state.now),extra)
  await s.attach(page)
  const checked=snapshot.find(b=>b.category==='text')!.date
  const score={id,level:'max',rank:2,score:1591,samples:575,range:[1,3]}
  const boards=[{category:'text',date:checked,total:36,rows:[score,{...score,id:id+'-pro',score:1495,rank:3}]}]
  const profiles=[
    {id,via:'official',inputs:['text','image','audio'],tools:['视频理解'],checked},
    {id:gem,via:'openrouter',inputs:['text','video'],tools:[],checked},
  ]
  let calls=0
  await page.route('**/api/benchmarks**',route=>{
    expect(route.request().headers()['x-quotaflow-profiles']).toBe('1')
    if(++calls>2)return route.abort()
    return route.fulfill({json:{boards,profiles:calls===1?[]:profiles,refreshing:calls===1}})
  })
  await page.goto('./')
  const quick=page.locator('.live-codex .model-feature')
  await quick.first().click()
  const sheet=dialog(page)
  await expect(sheet.locator('.score-hero')).toContainText('1,591')
  await expect(sheet.locator('.score-note')).toContainText('输入能力待收录')
  await expect(sheet.locator('.input-modes li')).toHaveText(['文本','图像','音频'],{timeout:14000})
  await expect(sheet.locator('.score-rank b')).toHaveText('#2')
  await expect(sheet.locator('.score-cap a')).toHaveAttribute('href','https://developers.openai.com/api/docs/models/'+id)
  await expect(sheet.locator('.model-tools')).toContainText('视频理解')
  await layout(page)
  await button(page,'关闭').click()
  await quick.last().click()
  await expect(sheet.locator('.score-hero')).toContainText('1,495')
  await expect(sheet.locator('.score-note')).toContainText('输入能力待收录')
  await expect(sheet.locator('.model-inputs')).toHaveCount(0)
  await button(page,'关闭').click()
  const comet=page.locator('.live-gemini .model-feature').first()
  await comet.click()
  await expect(sheet.locator('.input-modes li')).toHaveText(['文本','视频'])
  await expect(sheet.locator('.score-cap a')).toHaveAttribute('href','https://openrouter.ai/google/'+gem)
  await expect(sheet.locator('.score-note')).toContainText('跑分待收录')
  await expect(sheet.locator('.score-hero')).toHaveCount(0)
  await layout(page)
  if(info.project.name==='iphone')await capture(page,'iphone-score-discovery')
  expect(calls).toBe(2)
  await page.reload()
  await quick.first().click()
  await expect.poll(()=>calls).toBe(3)
  await expect(sheet.locator('.score-hero')).toContainText('1,591')
  await expect(sheet.locator('.input-modes li')).toHaveText(['文本','图像','音频'])
})
