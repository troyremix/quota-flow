import {DateTime} from 'luxon'
import {emptyLedger,uid, type Ledger,type Project,type Session,type Subscription} from './schema'
import {preset} from './catalog'
import {HOUR,makeQuota,usageChange} from './quota'

const examples=[
  ['移动端界面适配','设计登录页','修复导航栏安全区','调整动效和表单反馈'],
  ['完善 API 文档','整理接口权限','优化搜索响应时间','排查构建缓存问题'],
  ['梳理文章大纲','润色开篇文案','整理灵感与参考资料','生成月度内容计划'],
  ['整理用户反馈','回顾季度计划','分析竞品','总结迭代进度'],
]
export function sampleData(now:number):Ledger{
  const today=DateTime.fromMillis(now).startOf('day')
  const data=emptyLedger()
  const started=now-42*24*HOUR
  const init=(p:Subscription['provider'],used:number,minutes:number,count:number,price:number):Subscription=>{
    const s=preset(p,now)
    const q=s.quotas[0]
    Object.assign(q,{used,measuredAt:now-9*60000,next:now+minutes*60000,count,day:new Date(now+minutes*60000).getDate()})
    if(s.quotas[1]) Object.assign(s.quotas[1],{used:p==='claude'?21:34,measuredAt:q.measuredAt,next:now+4*24*HOUR,count:3})
    return {...s,price,createdAt:started}
  }
  const claude=init('claude',32,48,21,100)
  const openai=init('chatgpt',68,138,16,20)
  const gemini=init('gemini',45,345,12,19.99)
  const cursor=init('cursor',24,2640,2,20)
  const copilot=init('copilot',55,6*1440+380,3,10)
  Object.assign(copilot.quotas[0],{unit:'次',cap:300,used:165,title:'高级请求'})
  const codex=init('codex',16,243,30,20)
  codex.quotas[1].used=12
  codex.plan='ChatGPT Pro'
  codex.price=200
  openai.quotas=[{...makeQuota('hours',now,'消息额度',3),...openai.quotas[0],title:'消息额度'}]
  data.subs=[claude,openai,gemini,codex,cursor,copilot]
  data.projects=([
    ['个人作品集网站','globe','blue',75,'完善移动端交互，准备发布摄影与设计作品。'],
    ['效率工具开发','code','purple',48,'整理需求，开发跨平台的小工具。'],
    ['AI 学习笔记','file','orange',32,'记录实践过程，梳理技术与写作素材。'],
    ['产品调研','layers','green',100,'整理访谈、反馈和竞品分析。'],
  ] as const).map(([name,icon,color,progress,description],i):Project=>({
    id:uid(),name,icon,color,progress,description,updatedAt:now-(i+1)*HOUR,
  }))
  const counts=[4,7,4,6,9,5,8,5,3,6,3,4,6,4,4,5,6,2,4,6,3,4,3,5,3,6,4,3,6,4,8,5,9,6,7]
  const sessions:Session[]=[]
  for(let n=0;n<counts.length;n++){
    const day=today.minus({days:n})
    for(let i=0;i<counts[counts.length-1-n];i++){
      const sub=data.subs[(i+3*n)%data.subs.length]
      const index=(i+n)%4
      const project=data.projects[index]
      const at=n===0 ? now-Math.floor((now-today.toMillis())*(i+1)/9) : day.plus({hours:21-i*1.5,minutes:(17*i+5*n)%50}).toMillis()
      sessions.push({id:uid(),title:examples[index][(n+Math.floor(i/4))%4],note:'',link:'',provider:sub.provider,subId:sub.id,subName:sub.name,
        projectId:project.id,projectName:project.name,at,minutes:15+((i*11+n*5)%56),amounts:[]})
    }
  }
  data.sessions=sessions
  data.changes=[claude,openai,codex].map((s,i)=>{
    const q=s.quotas[0]
    return usageChange(s.id,q,'auto',80+i*6,0,Math.floor(now-(now-today.toMillis())*(i+1)/4),1)
  })
  return data
}

// Publicly documented models, not a claim about a connected subscription.
// The demo's availability, quota and default selection are illustrative.
export function exampleModels(provider:'codex'|'gemini'):import('./telemetry').Catalog{
  const levels=['low','medium','high','xhigh','max']
  const meta={first:0,primary:false,added:false}
  const items=provider==='codex'?
    ['6.3 Astra','6.2 Astra','6.2 Sol','6.1 Terra','6.1 Sol','6 Astra','6 Sol','6 Luna','5.6 Luna'].map((version,i)=>({
      ...meta,id:'gpt-'+version.toLowerCase().replace(' ','-'),name:'GPT-'+version,efforts:levels,primary:!i,
    })):
    ['Neon','Carbon'].flatMap((family,i)=>levels.slice(0,i?3:4).map(level=>({
      ...meta,id:'gemini-4-'+family.toLowerCase()+'-'+level,name:'Gemini '+family+' ('+level+')',efforts:[],
    })))
  return {items,at:0,state:'unknown',absent:[],activityAt:0,activityError:false}
}
