import {test,expect,type Page} from '@playwright/test'
import {button,dialog,service,discover,readings,capture,fit} from './live-service'

test.use({serviceWorkers:'block'})
async function start(page:Page){
  const s=await service()
  await s.pair()
  const extra=discover(s.state.now)
  extra.codex.catalog!.items=['1.4 Astra','1.3 Astra','1.3 Sol','1.2 Terra','1.2 Sol','1 Astra','1 Sol','1 Luna','0.9 Luna']
    .map((version,i)=>({id:'demo-'+version.toLowerCase().replace(' ','-'),name:'GPT-'+version,primary:!i,efforts:['low','medium','high','xhigh','max']}))
  await s.push(readings(s.state.now),extra)
  await s.attach(page)
  await page.goto('./')
  await expect(page.locator('.live-codex .model-feature')).toHaveCount(2)
  return s
}
async function checkWidth(page:Page){
  await fit(page)
  const overflow=await page.locator('.sheet-body,.model-scene,.model-item,.model-feature,.model-sources').evaluateAll(els=>
    els.filter(el=>el.scrollWidth-el.clientWidth>1).map(el=>el.className))
  expect(overflow).toEqual([])
}
async function artLoaded(page:Page){
  await expect.poll(()=>page.locator('.model-scene img').evaluateAll(imgs=>imgs.every(el=>(el as HTMLImageElement).naturalWidth>0))).toBe(true)
}
test('library shows all efforts, searches, pins, undoes and restores both views across connections',async({page,browser},info)=>{
  test.setTimeout(115000)
  if(info.project.name==='iphone')await page.setViewportSize({width:393,height:852})
  const s=await start(page)
  const home=page.locator('.live-codex .model-feature strong')
  await expect(home).toHaveText(['GPT-1.4 Astra','GPT-1.3 Sol'])
  await checkWidth(page)
  await capture(page,info.project.name+'-library-home')
  if(info.project.name==='iphone'){
    for(const [width,height,top,bottom] of [[320,568,20,0],[375,667,0,0],[390,664,0,34]]){
      await page.setViewportSize({width,height})
      const safe=await page.addStyleTag({content:':root{--safe-top:'+top+'px;--safe-bottom:'+bottom+'px}'})
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
      await checkWidth(page)
      // On the shortest display the second model preview scrolls, but both reset times must fit.
      const target=height===568?'.live-gemini .live-lanes':'.live-gemini'
      const gap=await page.evaluate(selector=>document.querySelector('.bottom-nav')!.getBoundingClientRect().top
        -document.querySelector(selector)!.getBoundingClientRect().bottom,target)
      expect(gap,'dock clearance at '+width+'x'+height).toBeGreaterThanOrEqual(0)
      await safe.evaluate(el=>el.parentNode?.removeChild(el))
    }
    await page.setViewportSize({width:393,height:852})
  }
  await page.locator('.live-codex .model-feature').first().click()
  await expect(dialog(page).locator('code')).toHaveText('demo-1.4-astra')
  await button(page,'关闭').click()
  await button(page,'Codex 可选模型').click()
  const sheet=dialog(page)
  await expect(sheet.getByRole('heading',{name:'全部模型'})).toBeVisible()
  await expect(sheet.locator('.model-item')).toHaveCount(9)
  await expect(sheet.locator('.model-levels span')).toHaveText(['Low','Medium','High','XHigh','Max'])
  await expect(sheet.locator('details')).toHaveCount(0)
  await checkWidth(page)
  if(info.project.name==='iphone')await expect(sheet.locator('.model-item').last()).toBeInViewport({ratio:0.98})
  await capture(page,info.project.name+'-library-list')
  await button(page,'搜索模型').click()
  const search=sheet.getByRole('searchbox')
  await search.fill('not-in-catalog')
  await expect(sheet).toContainText('没有匹配')
  await search.fill('DEMO-1.2-TERRA')
  await expect(sheet.locator('.model-item')).toHaveCount(1)
  await button(page,'首页置顶 GPT-1.2 Terra').click()
  await expect(home).toHaveText(['GPT-1.2 Terra'])
  await button(page,'关闭搜索').click()
  await button(page,'首页置顶 GPT-1.3 Sol').click()
  await expect(home).toHaveText(['GPT-1.2 Terra','GPT-1.3 Sol'])
  await button(page,'首页置顶 GPT-1.3 Astra').click()
  await expect(home).toHaveText(['GPT-1.2 Terra','GPT-1.3 Astra'])
  await button(page,'撤销').click()
  await expect(home).toHaveText(['GPT-1.2 Terra','GPT-1.3 Sol'])
  await button(page,'切换到画廊').click()
  await expect(sheet.locator('.model-scene')).toHaveCount(4)
  await expect(sheet.locator('.model-versions button')).toHaveCount(9)
  await artLoaded(page)
  await checkWidth(page)
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
  await capture(page,info.project.name+'-library-gallery')
  await button(page,'GPT-1.3 Astra').click()
  await expect(sheet.locator('code')).toHaveText('demo-1.3-astra')
  await button(page,'返回').click()
  await button(page,'Antigravity').click()
  await expect(sheet.locator('.model-scene')).toHaveCount(2)
  await button(page,'Gemini Neon XHigh').click()
  await expect(sheet.locator('.model-id.chosen code')).toHaveText('gemini-4-neon-xhigh')
  await checkWidth(page)
  await button(page,'置顶到首页').click()
  await expect(button(page,'取消首页置顶')).toBeVisible()
  await button(page,'关闭').click()
  const savedLedger=()=>JSON.parse(String(s.sqlite.prepare('SELECT document FROM ledgers').get()?.document??'{}'))
  await expect.poll(()=>savedLedger().modelLibrary).toEqual({codex:['demo-1.2-terra','demo-1.3-sol'],gemini:['gemini-4-neon'],view:'gallery'})
  expect(savedLedger().subs).toEqual([])
  expect(savedLedger().sessions).toEqual([])
  // A clean client has no shared local storage. Load via the private ledger endpoint.
  const other=await browser.newPage({serviceWorkers:'block',baseURL:info.project.use.baseURL})
  try{
    await s.attach(other)
    await other.goto('./')
    await expect(other.locator('.live-codex .model-feature strong')).toHaveText(['GPT-1.2 Terra','GPT-1.3 Sol'])
    await button(other,'Antigravity 可选模型').click()
    await expect(dialog(other).locator('.model-gallery')).toBeVisible()
    await button(other,'切换到清单').click()
    await expect(dialog(other).locator('.model-name')).toHaveCount(2)
    await expect.poll(()=>savedLedger().modelLibrary.view).toBe('list')
  }finally{await other.close()}
  await page.reload()
  await expect.poll(()=>page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('quota-flow'+location.pathname);r.onsuccess=()=>resolve(r.result)})
    const r=db.transaction('books').objectStore('books').get('personal')
    const view=await new Promise<string>(resolve=>{r.onsuccess=()=>resolve(r.result.ledger.modelLibrary?.view)})
    db.close()
    return view
  })).toBe('list')
  await button(page,'Codex 可选模型').click()
  await expect(dialog(page).locator('.model-list')).toBeVisible()
  await expect(button(page,'首页置顶 GPT-1.2 Terra')).toHaveAttribute('aria-pressed','true')
})
test('preview data stays in demo space and changes survive reload without a backend',async({page},info)=>{
  await page.goto('./')
  await button(page,'Codex 可选模型').click()
  await expect(dialog(page)).toContainText('演示模型')
  await button(page,'切换到画廊').click()
  await expect(dialog(page).locator('.model-scene')).toHaveCount(4)
  await page.reload()
  await button(page,'Antigravity 可选模型').click()
  await expect(dialog(page).locator('.model-gallery')).toBeVisible()
  if(info.project.name==='chromium'){
    for(const [width,height] of [[320,568],[375,667],[430,932],[740,750],[768,1024],[852,393]]){
      await page.setViewportSize({width,height})
      await page.evaluate(()=>document.fonts.ready)
      await checkWidth(page)
    }
  }
  await button(page,'关闭').click()
  await button(page,'示例空间').click()
  await dialog(page).getByRole('button',{name:/^我的空间/}).click()
  await expect(page.locator('.model-preview')).toHaveCount(0)
})
