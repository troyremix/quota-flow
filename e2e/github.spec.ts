import {test,expect,type Page} from '@playwright/test'
import {mkdir} from 'node:fs/promises'
import {emptyLedger,type Ledger} from '../src/core/schema'
import {preset} from '../src/core/catalog'
import {type GitProject,type GitResponse} from '../src/core/github'

test.use({serviceWorkers:'block'})
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const dialog=(p:Page)=>p.getByRole('dialog')
const stamp=Date.now()
function repo(id:number,name:string,done:number,total:number,extra:Partial<GitProject>={}):GitProject{
  return {id:'gh_r_'+id,name,description:'',private:false,archived:false,fork:false,updatedAt:stamp-id*60000,pushedAt:stamp-id*3600000,
    board:null,sampledAt:stamp,incomplete:false,details:{
      issues:{done,total},pulls:{open:2,total:6,merged:4},milestones:[{number:3,title:'首个版本',counts:{done:3,total:4},due:null}],
      checklist:null,commits:53-id,commitAt:stamp-id*3600000,sha:'b'.repeat(40),
    },...extra}
}
function backend(){
  const state={revision:1,ledger:{...emptyLedger(),subs:[preset('codex',stamp)]} as Ledger,refreshes:0,offline:false,
    data:{state:'public',catalog:{at:stamp,login:'demo-owner',limited:false,projects:[
      repo(1,'Paperplane',15,20),repo(2,'studio-notes',0,0),repo(3,'field-guide',4,10),
      repo(4,'Mori',2,2),repo(5,'open-source-reader',0,0),repo(6,'canvas-lab',0,0),
      repo(7,'test-fork',1,4,{fork:true}),repo(8,'archived-kit',1,1,{archived:true}),
    ]},warning:null,retryAt:0,canInstall:true,installUrl:null,boards:'unknown',now:stamp} satisfies GitResponse as GitResponse}
  const attach=async(p:Page,path='./')=>{
    await p.route('**/quota-flow/',async route=>{
      const response=await route.fetch()
      await route.fulfill({response,body:(await response.text()).replace('<head>','<head><meta name="quotaflow-sync" content="account">')})
    })
    await p.route('**/api/*',async route=>{
      const req=route.request()
      if(req.headers()['x-quotaflow']!=='1')return route.fulfill({status:403})
      if(req.url().endsWith('/api/live'))return route.fulfill({json:{serverTime:Date.now(),feed:null}})
      if(req.url().endsWith('/api/github')){
        if(state.offline)return route.abort()
        if(req.method()==='POST'){
          expect(req.postDataJSON()).toEqual({action:'refresh'})
          state.refreshes++
        }
        return route.fulfill({json:state.data})
      }
      if(req.method()==='GET')return route.fulfill({json:{rev:state.revision,ledger:state.ledger}})
      const {rev,ledger}=req.postDataJSON()
      if(rev!==state.revision)return route.fulfill({status:409})
      state.revision++
      state.ledger=ledger
      return route.fulfill({json:{rev:state.revision}})
    })
    await p.goto(path)
    if(path!=='./')return
    await button(p,'项目').click()
    await expect(p.locator('.git-row').first()).toBeVisible()
  }
  return {state,attach}
}
async function check(page:Page,name?:string){
  await page.evaluate(()=>document.fonts.ready)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  if(await dialog(page).count()){
    expect(await dialog(page).locator('.sheet-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  }
  if(name){
    await mkdir('artifacts',{recursive:true})
    await page.screenshot({path:'artifacts/'+name+'.png',scale:'css',animations:'disabled'})
  }
}

test('cloud GitHub discovery, manual correction, new devices and restoration after a repository rename',async({page,browser},info)=>{
  const {state,attach}=backend()
  if(info.project.name==='iphone')await page.setViewportSize({width:393,height:852})
  await attach(page)
  await expect(page.locator('.git-row')).toHaveCount(6)
  await expect(button(page,'Paperplane 修正进度')).toContainText('75%')
  await expect(button(page,'studio-notes 修正进度')).toHaveText('待评估')
  await button(page,'studio-notes 项目详情').click()
  await expect(dialog(page)).toContainText('暂无任务')
  await button(page,'关闭').click()
  const search=page.getByRole('searchbox',{name:'搜索项目'})
  await search.fill('studio')
  await expect(search).toBeFocused()
  await expect(page.locator('.git-row')).toHaveCount(1)
  await button(page,'清空搜索').click()
  await expect(page.locator('.git-row')).toHaveCount(6)
  await check(page,info.project.name+'-github')
  await button(page,'待评估').click()
  await expect(page.locator('.git-row')).toHaveCount(3)
  await button(page,'全部').click()
  await button(page,'Paperplane 项目详情').click()
  await expect(dialog(page)).toContainText('2 开放 · 4 已合并')
  await check(page,info.project.name+'-github-detail')
  await button(page,'更新进度').click()
  await button(page,'手动修正').click()
  await dialog(page).getByRole('textbox',{name:'进度百分比'}).fill('62')
  await check(page,info.project.name+'-github-edit')
  await button(page,'保存进度').click()
  await expect.poll(()=>state.ledger.github?.choices?.gh_r_1?.manual).toBe(62)
  expect(state.ledger.projects).toHaveLength(0)
  const current=state.data.catalog!.projects[0]
  current.name='Paperplane-iOS'
  current.details!.issues={done:19,total:20}
  await button(page,'刷新 GitHub').click()
  await expect(button(page,'Paperplane-iOS 修正进度')).toContainText('62%')
  if(info.project.name==='chromium'){
    const other=await browser.newPage({serviceWorkers:'block'})
    try{
      await attach(other)
      await expect(button(other,'Paperplane-iOS 修正进度')).toContainText('62%')
    }finally{await other.close()}
  }
  await button(page,'Paperplane-iOS 修正进度').click()
  await dialog(page).getByRole('button',{name:/恢复自动/}).click()
  await button(page,'保存进度').click()
  await expect(button(page,'Paperplane-iOS 修正进度')).toContainText('95%')
  await expect.poll(()=>state.ledger.github?.choices?.gh_r_1?.manual).toBeUndefined()
  expect(state.refreshes).toBe(1)
})

test('GitHub settings, narrow and dark layouts, optional forks, hidden repositories and offline refresh',async({page},info)=>{
  const {state,attach}=backend()
  await attach(page)
  await button(page,'GitHub 同步设置').click()
  await expect(button(page,'在 GitHub 上授权')).toBeVisible()
  await check(page,info.project.name+'-github-settings')
  await dialog(page).getByRole('switch',{name:'显示 Fork 仓库'}).click()
  await dialog(page).locator('summary').click()
  await dialog(page).getByRole('switch',{name:'Mori',exact:true}).click()
  await button(page,'保存设置').click()
  await expect.poll(()=>state.ledger.github?.forks).toBe(true)
  await expect(button(page,'test-fork 修正进度')).toBeVisible()
  await expect(page.locator('.git-rows')).not.toContainText('Mori')
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
  if(info.project.name==='iphone')await page.setViewportSize({width:320,height:568})
  await check(page,info.project.name+'-github-dark')
  await button(page,'studio-notes 修正进度').click()
  await check(page)
  await button(page,'手动修正').click()
  await dialog(page).getByRole('textbox',{name:'进度百分比'}).fill('0')
  await button(page,'保存进度').click()
  await expect(button(page,'studio-notes 修正进度')).toContainText('0%')
  await expect.poll(()=>state.ledger.github?.choices?.gh_r_2?.manual).toBe(0)
  state.offline=true
  await button(page,'刷新 GitHub').click()
  await expect(page.locator('.git-strip')).toContainText('无法读取')
  await expect(button(page,'Paperplane 修正进度')).toContainText('75%')
  await button(page,'总览').click()
  await expect(page.locator('.project-line').first()).toBeVisible()
  await check(page)
})

test('linking, editing, restoring a backup and detaching a local project preserve its sessions and original progress',async({page})=>{
  const {state,attach}=backend()
  const sub=state.ledger.subs[0]
  state.ledger.projects=[{id:'local-42',name:'我的笔记',color:'purple',icon:'code',description:'初版',updatedAt:stamp,progress:42}]
  state.ledger.sessions=[{id:'s1',subId:sub.id,subName:sub.name,amounts:[],provider:sub.provider,at:stamp,minutes:15,
    projectId:'gh_r_2',projectName:'studio-notes',title:'笔记整理',note:'',link:''}]
  await attach(page)
  await expect(page.locator('.project-grid')).toContainText('我的笔记')
  await button(page,'studio-notes 修正进度').click()
  await dialog(page).getByRole('combobox',{name:/关联已有项目/}).selectOption('local-42')
  await expect(dialog(page).getByRole('textbox',{name:'进度百分比'})).toHaveValue('42')
  await button(page,'保存进度').click()
  await expect.poll(()=>state.ledger.sessions[0].projectId).toBe('local-42')
  await expect(button(page,'我的笔记 修正进度')).toContainText('42%')
  await expect(page.locator('.project-grid')).toHaveCount(0)
  const backup=JSON.stringify(state.ledger)
  await button(page,'我的笔记 项目详情').click()
  await expect(dialog(page)).toContainText('笔记整理')
  await button(page,'编辑已关联的项目').click()
  await dialog(page).getByRole('textbox',{name:'项目名称'}).fill('个人手记')
  await button(page,'保存修改').click()
  await expect.poll(()=>state.ledger.projects[0].name).toBe('个人手记')
  await expect(button(page,'个人手记 修正进度')).toContainText('42%')
  await button(page,'设置').click()
  await dialog(page).getByRole('button',{name:/备份与迁移/}).click()
  await dialog(page).locator('input[type=file]').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(backup)})
  await button(page,'确认恢复').click()
  await expect.poll(()=>state.ledger.projects[0].name).toBe('我的笔记')
  await button(page,'我的笔记 修正进度').click()
  await dialog(page).getByRole('combobox',{name:/关联已有项目/}).selectOption('')
  await button(page,'自动同步').click()
  await button(page,'保存进度').click()
  await expect(button(page,'studio-notes 修正进度')).toContainText('待评估')
  await expect(page.locator('.project-grid')).toContainText('42%')
  await expect.poll(()=>state.ledger.github?.choices?.gh_r_2.localId).toBeUndefined()
  expect(state.ledger.sessions[0].projectId).toBe('local-42')
  expect(state.ledger.projects).toHaveLength(1)
})

test('a private GitHub settings link loads cloud choices first and never leaves private data in the public cache',async({page})=>{
  const {state,attach}=backend()
  state.ledger.github={forks:true,choices:{gh_r_1:{manual:39}}}
  state.data.state='connected'
  state.data.installUrl='https://github.com/settings/installations/12'
  state.data.boards='restricted'
  state.data.catalog!.projects.push(repo(9,'example-private',1,4,{private:true}))
  await attach(page,'./#projects/github')
  await expect(dialog(page)).toContainText('只读授权已连接')
  await expect(dialog(page)).toContainText('无法读取个人 Projects')
  await expect(dialog(page).getByRole('switch',{name:'显示 Fork 仓库'})).toBeChecked()
  await expect(dialog(page).getByRole('link',{name:/管理 GitHub 授权/})).toHaveAttribute('href',state.data.installUrl)
  await button(page,'保存设置').click()
  await expect(button(page,'Paperplane 修正进度')).toContainText('39%')
  await expect(button(page,'example-private 修正进度')).toContainText('25%')
  const cached=await page.evaluate(()=>localStorage.getItem('quotaflow:github:public:v1'))
  expect(cached).toContain('Paperplane')
  expect(cached).not.toContain('example-private')
  expect(cached).not.toContain('/installations/')
  state.data.catalog!.projects=state.data.catalog!.projects.filter(p=>!p.private)
  state.data.state='install'
  state.data.warning='install'
  state.data.installUrl='https://github.com/apps/sample-app/installations/new'
  await button(page,'刷新 GitHub').click()
  await expect(button(page,'example-private 修正进度')).toHaveCount(0)
  await expect(page.locator('.git-strip')).toContainText('请检查 GitHub 授权')
  await button(page,'GitHub 同步设置').click()
  await expect(dialog(page).getByRole('link',{name:/继续安装/})).toHaveAttribute('href',state.data.installUrl)
})

test('public commit activity can advance while task counts are rate limited; manual choices still win',async({page},info)=>{
  const {state,attach}=backend()
  const cat=state.data.catalog!
  cat.feed={at:stamp,read:8,total:8}
  state.data.warning='rate'
  state.data.retryAt=stamp+900000
  const p=cat.projects[1]
  p.recent={sha:'c'.repeat(40),commitAt:stamp+100,after:2,checklist:{done:1,total:4}}
  state.ledger.github={choices:{gh_r_2:{manual:60}}}
  if(info.project.name==='iphone')await page.setViewportSize({width:320,height:650})
  await attach(page)
  await expect(page.locator('.git-strip')).toContainText('已检查提交')
  await expect(page.locator('.git-row').first()).toContainText('新提交 2 次')
  await expect(button(page,'studio-notes 修正进度')).toContainText('60%')
  await check(page)
  await button(page,'studio-notes 项目详情').click()
  await expect(dialog(page)).toContainText('自动进度 25%')
  await expect(dialog(page)).toContainText('上次统计的提交数')
  await expect(dialog(page)).toContainText('最近提交')
  await expect(dialog(page)).toContainText('任务和 PR 统计截至')
  await expect(dialog(page).getByRole('link',{name:/ccccccc/})).toHaveAttribute('href','https://github.com/demo-owner/studio-notes/commit/'+'c'.repeat(40))
  await check(page)
  await button(page,'关闭').click()
  await button(page,'GitHub 同步设置').click()
  await expect(dialog(page)).toContainText('已检查 8 个公开仓库的提交')
  await expect(dialog(page)).toContainText('后重试')
  await check(page)
})
