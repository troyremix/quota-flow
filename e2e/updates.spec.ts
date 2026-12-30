import {test,expect,type Page} from '@playwright/test'
import {service,readings,button,dialog,capture,fit,discover} from './live-service'

test.use({serviceWorkers:'block'})
const minute=60000
async function start(page:Page){
  const s=await service()
  await s.pair()
  const {now}=s.state
  const old=readings(now)
  old.codex.windows[0].next=now+minute
  old.codex.windows[0].left=0
  await s.push(old,discover(now))
  s.state.now+=2*minute
  await s.push(readings(s.state.now),discover(s.state.now,true))
  await s.attach(page)
  await page.goto('./')
  await expect(page.locator('.live-codex .model-row')).toContainText('新增 1')
  return s
}
async function sheetFits(page:Page){
  await fit(page)
  expect(await dialog(page).locator('.sheet-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
}
test('new models, effort groups, links, stale reads and subsequent scans appear in separate account sheets',async({page},info)=>{
  const s=await start(page)
  const launches={at:s.state.now,items:[{title:'Example release in Codex',anchor:'#example',date:s.state.now}]}
  await page.route('**/api/model-news',route=>route.fulfill({json:{codex:launches,gemini:{at:s.state.now,items:[]}}}))
  await expect(page.locator('.live-codex .model-row')).toContainText('3 款')
  await expect(page.locator('.live-gemini .model-row')).toContainText('2 款')
  await expect(page.locator('.live-gemini .badge-new')).toHaveCount(0)
  await expect(page.getByText(/使用建议|优先使用|平均剩余|每小时约/)).toHaveCount(0)
  if(info.project.name==='iphone')await page.setViewportSize({width:393,height:852})
  await fit(page)
  await capture(page,info.project.name+'-2-home')
  if(info.project.name==='iphone'){
    expect(await page.evaluate(()=>document.querySelector('.facts')!.getBoundingClientRect().bottom
      <=document.querySelector('.bottom-nav')!.getBoundingClientRect().top)).toBe(true)
    for(const [width,height,top,bottom] of [[375,812,44,34],[393,852,59,34],[430,932,59,34],[393,852,0,0]]){
      await page.setViewportSize({width,height})
      await page.evaluate(([top,bottom])=>{
        document.documentElement.style.setProperty('--safe-top',top+'px')
        document.documentElement.style.setProperty('--safe-bottom',bottom+'px')
      },[top,bottom])
      await fit(page)
      const space=await page.evaluate(()=>document.querySelector('.bottom-nav')!.getBoundingClientRect().top
        -document.querySelector('.live-gemini')!.getBoundingClientRect().bottom)
      expect(space,'card clearance at '+height+'px with insets').toBeGreaterThanOrEqual(0)
      if(top&&width===393)await capture(page,'iphone-2-safe')
    }
  }
  await button(page,'Codex 可选模型').click()
  await expect(dialog(page).locator('.model-item')).toHaveCount(3)
  await expect(dialog(page).locator('details')).toHaveCount(0)
  await expect(dialog(page).locator('.model-name').first()).toContainText('Low · Medium · High')
  await capture(page,info.project.name+'-2-models')
  await dialog(page).locator('.model-name').first().click()
  await expect(dialog(page).locator('code').first()).toBeVisible()
  await expect(dialog(page).locator('.model-chips span')).toHaveText(['Low','Medium','High'])
  await sheetFits(page)
  await button(page,'返回').click()
  await button(page,'官方模型动态').click()
  await expect(dialog(page).getByRole('link',{name:/Example release/})).toHaveAttribute('href','https://learn.chatgpt.com/docs/changelog#example')
  await expect(dialog(page)).toContainText('实际可选模型以账号检测为准')
  await button(page,'关闭').click()
  await button(page,'Antigravity 可选模型').click()
  await expect(dialog(page).locator('.model-name').first()).toContainText('Low · Medium · High · XHigh')
  await dialog(page).locator('.model-name').first().click()
  await expect(dialog(page).locator('.model-id code')).toHaveCount(4)
  await expect(dialog(page)).toContainText('gemini-4-neon-xhigh')
  await sheetFits(page)
  await capture(page,info.project.name+'-2-variants')
  await button(page,'关闭').click()
  s.state.now+=5*minute
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await expect(page.locator('.live-codex .model-row')).toContainText('上次可选模型')
  await expect(page.locator('.badge-new')).toHaveCount(0)
  s.state.now+=minute
  const failed=discover(s.state.now)
  failed.codex.catalog={status:'error',items:[]}
  await s.push(readings(s.state.now),failed)
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
  await expect(page.locator('.live-gemini .model-row')).not.toContainText('上次可选模型')
  await expect(page.locator('.live-codex .model-row')).toContainText('上次可选模型')
  await button(page,'Codex 可选模型').click()
  await expect(dialog(page)).toContainText('当前可用性待确认')
  await expect(dialog(page)).toContainText('GPT Next mini')
  await sheetFits(page)
})
test('7 and 30 day report separates estimated deadlines, missing samples, active days and private session metadata',async({page},info)=>{
  const s=await start(page)
  if(info.project.name==='iphone')await page.setViewportSize({width:393,height:852})
  await button(page,'用量报告').click()
  await expect(dialog(page).locator('.report-section')).toHaveCount(2)
  const codex=dialog(page).locator('.report-section').first()
  await expect(codex.locator('.report-metrics strong')).toHaveText(['100%','0%','1 次'])
  await expect(codex).toContainText('1 次 / 1 天')
  await button(page,'近 30 天').click()
  await expect(button(page,'近 30 天')).toHaveAttribute('aria-pressed','true')
  await codex.locator('summary').click()
  await expect(codex).toContainText('已用 100% · 剩余 0%')
  await sheetFits(page)
  await capture(page,info.project.name+'-2-report')
  await codex.getByRole('combobox').selectOption('1')
  await expect(codex.locator('.report-metrics strong')).toHaveText(['—','—','0 次'])
  await button(page,'关闭').click()
  await button(page,'会话').click()
  await expect(page.locator('.session-line')).toHaveCount(1)
  await page.locator('.session-line').first().click()
  await expect(dialog(page)).toContainText('自动记录 · 时间表示最后活动')
  await button(page,'编辑会话').click()
  await expect(dialog(page).getByLabel('使用的订阅')).toBeDisabled()
  await expect(dialog(page)).toContainText('最后活动时间')
  await dialog(page).getByLabel('会话标题').fill('核对计划')
  await button(page,'保存修改').click()
  await expect(page.locator('.session-line')).toContainText('核对计划')
  await expect.poll(()=>s.sqlite.prepare('SELECT COUNT(*) AS n FROM ledgers').get()?.n).toBe(1)
  s.state.now+=minute
  await s.push(readings(s.state.now),discover(s.state.now,true))
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
  await expect(page.locator('.session-line')).toHaveCount(1)
  await expect(page.locator('.session-line')).toContainText('核对计划')
  await page.locator('.session-line').click()
  await button(page,'编辑会话').click()
  await button(page,'删除会话').click()
  await dialog(page).getByRole('button',{name:'确认删除'}).click()
  await expect(page.locator('.session-line')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.auto-session')).toContainText('自动记录')
  await expect(page.locator('.session-line')).toHaveCount(0)
})
test('pinning a project and editing its next action survive unrelated saves and a reload',async({page},info)=>{
  await page.goto('./')
  await button(page,'项目').click()
  const target=page.locator('.project-open').filter({hasText:'AI 学习笔记'})
  await target.click()
  await button(page,'置顶项目').click()
  await expect(button(page,'已置顶')).toHaveAttribute('aria-pressed','true')
  await dialog(page).getByLabel('下一步').fill('整理项目清单')
  await button(page,'保存').click()
  await expect(dialog(page).locator('.next-action button')).toHaveCount(0)
  await sheetFits(page)
  await capture(page,info.project.name+'-2-project')
  await button(page,'关闭').click()
  await page.reload()
  await expect(page.locator('.project-open').first()).toContainText('下一步 · 整理项目清单')
  await button(page,'总览').click()
  await expect(page.locator('.project-line').first()).toContainText('整理项目清单')
  await fit(page)
})

test('notification settings are opt-in and handle permission, quiet times, testing and removal without a real send',async({page},info)=>{
  const s=await service()
  await s.attach(page)
  const steps:string[]=[]
  const publicKey='B'+'X'.repeat(86)
  await page.route('**/api/push',async route=>{
    const req=route.request()
    expect(req.headers()['x-quotaflow-browser']).toMatch(/^[0-9a-f]{32}$/)
    if(req.method()==='GET')return route.fulfill({json:{publicKey,preferences:null}})
    const data=req.postDataJSON()
    steps.push(data.action)
    if(data.action==='register')expect(data.preferences.from).toBe(22)
    await route.fulfill({json:{ok:true}})
  })
  if(info.project.name==='chromium'){
    await page.addInitScript(()=>{
      const registration={pushManager:{
        getSubscription:async()=>null,
        subscribe:async()=>({endpoint:'https://web.push.apple.com/mock',toJSON:()=>({keys:{}})}),
      }}
      Object.defineProperty(window,'Notification',{configurable:true,value:{
        permission:'default',requestPermission:async()=>{
          document.documentElement.dataset.asked='yes'
          return 'granted'
        },
      }})
      Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:Object.assign(new EventTarget(),{
        ready:Promise.resolve(registration),getRegistration:async()=>registration,
      })})
    })
  }
  await page.goto('./')
  await button(page,'设置').click()
  await dialog(page).getByRole('button',{name:/系统通知/}).click()
  await sheetFits(page)
  expect(steps).toEqual([])
  if(info.project.name!=='chromium'){
    await expect(dialog(page)).toContainText('从主屏幕打开')
    await button(page,'添加到主屏幕').click()
    await expect(dialog(page)).toContainText('Safari')
    return
  }
  await expect(page.locator('html')).not.toHaveAttribute('data-asked','yes')
  await dialog(page).getByLabel('免打扰开始').selectOption('22')
  await button(page,'开启通知').click()
  await expect(page.locator('html')).toHaveAttribute('data-asked','yes')
  await expect(dialog(page)).toContainText('已为这台设备开启通知')
  await button(page,'发送测试通知').click()
  await expect(dialog(page)).toContainText('测试已提交')
  await button(page,'关闭这台设备的通知').click()
  await expect(dialog(page)).toContainText('已关闭这台设备的通知')
  expect(steps).toEqual(['register','test','remove'])
})
