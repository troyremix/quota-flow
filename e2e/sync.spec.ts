import {test,expect,type Page} from '@playwright/test'
import type {Ledger} from '../src/core/schema'

test.use({serviceWorkers:'block'})
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const dialog=(p:Page)=>p.getByRole('dialog')

test('two private devices recover from a concurrent change without silently losing records',async({page,browser,baseURL})=>{
  const state:{ledger:Ledger|null;rev:number}={ledger:null,rev:0}
  async function attach(p:Page){
    await p.route('**/quota-flow/',async route=>{
      const response=await route.fetch()
      const html=await response.text()
      await route.fulfill({response,body:html.replace('<head>','<head><meta name="quotaflow-sync" content="account">')})
    })
    await p.route('**/quota-flow/api/ledger',async route=>{
      const req=route.request()
      if(req.headers()['x-quotaflow']!=='1')return route.fulfill({status:403})
      if(req.method()==='GET')return route.fulfill({json:state})
      const value=req.postDataJSON()
      if(value.rev!==state.rev)return route.fulfill({status:409,json:{error:'conflict'}})
      state.ledger=value.ledger
      state.rev++
      return route.fulfill({json:{rev:state.rev}})
    })
    await p.goto(baseURL!)
    await expect(button(p,'我的空间')).toBeVisible()
    await expect(p.getByRole('heading',{name:'额度总览'})).toBeVisible()
  }
  await attach(page)
  await button(page,'添加订阅').click()
  await dialog(page).getByRole('button',{name:'ChatGPT',exact:true}).click()
  await dialog(page).getByLabel('订阅名称',{exact:true}).fill('我的写作助手')
  await dialog(page).getByRole('button',{name:'添加订阅',exact:true}).click()
  await expect.poll(()=>state.rev).toBe(1)
  expect(state.ledger?.subs.length).toBe(1)
  const peer=await browser.newContext({serviceWorkers:'block'})
  try{
    const second=await peer.newPage()
    await attach(second)
    await expect(button(second,'我的空间')).toBeVisible()
    await expect(second.locator('.sub-body')).toContainText('我的写作助手')
    await button(second,'更新额度').click()
    await dialog(second).getByRole('textbox',{name:/已用/}).fill('40')
    await button(page,'更新额度').click()
    await dialog(page).getByRole('textbox',{name:/已用/}).fill('26')
    await button(page,'保存额度').click()
    await expect.poll(()=>state.rev).toBe(2)
    await button(second,'保存额度').click()
    await expect(second.locator('.sync-banner')).toContainText('其他设备也有修改')
    await expect(second.locator('.sub-body .bar')).toHaveAttribute('aria-valuenow','40')
    expect(state.ledger?.subs[0].quotas[0].used).toBe(26)
    await second.locator('.sync-banner').click()
    await button(second,'使用云端版本').click()
    await button(second,'确认使用').click()
    await expect(second.locator('.sub-body .bar')).toHaveAttribute('aria-valuenow','26')
    await expect(second.locator('.sync-banner')).toHaveCount(0)
    await second.reload()
    await expect(second.locator('.sub-body .bar')).toHaveAttribute('aria-valuenow','26')
    expect(state.rev).toBe(2)
  }finally{await peer.close()}
})
