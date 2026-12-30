import {z} from 'zod'

export const providers = ['claude','codex','chatgpt','gemini','cursor','copilot','deepseek','kimi','perplexity','grok','qwen','doubao','opencode','windsurf','trae','mistral','zhipu','custom'] as const
export const periods = ['hours','day','week','month','once','manual'] as const
export const currencies = ['USD','CNY','EUR','HKD','TWD','JPY','GBP','CAD','AUD','SGD'] as const
export const projectIcons = ['box','code','palette','file','rocket','layers','globe','phone'] as const
export const colors = ['blue','purple','orange','green','pink','cyan','gold','slate'] as const
const time = z.number().int().min(0).max(4102444800000)
const id = z.string().regex(/^[A-Za-z0-9_-]{1,90}$/)
const label = z.string().trim().min(1).max(64)
const amount = z.number().nonnegative().max(1e15)
const count = z.number().int().nonnegative().max(100000000)
const zone = z.string().max(80).refine(value=>{
  try { new Intl.DateTimeFormat('en',{timeZone:value}); return true } catch { return false }
},'未知时区')
export const safeUrl = z.string().trim().max(2000).refine(value=>{
  if (!value) return true
  try {
    const url = new URL(value)
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
},'请输入完整的 https 或 http 链接')

export const quotaSchema = z.object({
  id, title: label, unit: z.string().trim().min(1).max(16),
  cap: amount.positive(), used: amount, measuredAt: time,
  period: z.enum(periods), hours: z.number().int().min(1).max(8760),
  next: time.nullable(), zone, day: z.number().int().min(1).max(31), count,
  cycleStart: time, // inclusive for session deltas, unlike a manual snapshot
}).refine(q=> (q.unit!=='%' || q.cap===100) && q.used<=q.cap,'用量超出额度上限')
.refine(q=>q.period==='manual' ? q.next===null : q.period==='once' || q.next!==null,'缺少重置时间')

export const subSchema = z.object({
  id, provider: z.enum(providers), name: label, plan: z.string().trim().max(64),
  price: z.number().nonnegative().max(1e8).nullable(), currency:z.enum(currencies),
  billing:z.enum(['month','year']), paused:z.boolean(), createdAt:time,
  quotas:z.array(quotaSchema).min(1).max(12),
})

export const projectSchema=z.object({
  id, name: label, description:z.string().max(2400), progress:z.number().int().min(0).max(100),
  color:z.enum(colors), icon:z.enum(projectIcons), updatedAt:time,
})

export const sessionSchema=z.object({
  id, title:z.string().trim().min(1).max(180), note:z.string().max(12000), link:safeUrl,
  subId:id, subName:label, provider:z.enum(providers), projectId:id.nullable(), projectName:z.string().max(64),
  at:time, minutes:z.number().int().nonnegative().max(10080),
  amounts:z.array(z.object({id, amount, unit:z.string().max(16), title:label})).max(12),
})

const changeSchema=z.object({
  id, subId:id, quotaId:id, quotaName:label, at:time,
  kind:z.enum(['auto','reset','snapshot','import']), before:amount, after:amount, unit:z.string().max(16),
  count, interval:z.number().nonnegative().max(8760),
})

const planInfo=z.object({
  name:label,plan:z.string().trim().max(64),
  price:z.number().nonnegative().max(1e8).nullable(),currency:z.enum(currencies),billing:z.enum(['month','year']),
})
export type PlanInfo=z.infer<typeof planInfo>

// Only local decisions are synced with the ledger. GitHub can change the
// repository name without invalidating a choice or a session link.
const gitChoice=z.object({
  manual:z.number().int().min(0).max(100).optional(),
  milestone:z.number().int().positive().optional(),
  localId:id.optional(),hidden:z.boolean().optional(),editedAt:time.optional(),
})
export type GitChoice=z.infer<typeof gitChoice>
const githubSettings=z.object({
  paused:z.boolean().optional(),forks:z.boolean().optional(),archived:z.boolean().optional(),
  choices:z.record(z.string().regex(/^gh_[rb]_[1-9]\d{0,19}$/),gitChoice).optional(),
}).refine(s=>{
  const rows=Object.values(s.choices??{})
  const linked=rows.flatMap(row=>row.localId?[row.localId]:[])
  return rows.length<=2000&&new Set(linked).size===linked.length
},'请勿将多个 GitHub 项目关联到同一本机项目')

// Only stable group keys are preferences. Availability always comes from the assistant.
const pins=z.array(z.string().regex(/^(?!sk-)[a-z0-9][a-z0-9._:+-]{0,95}$/i)).max(2)
  .refine(ids=>new Set(ids).size===ids.length)
const library=z.object({
  view:z.enum(['list','gallery']).optional(),codex:pins.optional(),gemini:pins.optional(),
})
export type LibraryPreferences=z.infer<typeof library>

export const dataSchema=z.object({
  version:z.literal(1),
  modelLibrary:library.optional(),
  github:githubSettings.optional(),
  projectNotes:z.record(id,z.object({pinned:z.boolean(),next:z.string().trim().max(180)}))
    .refine(notes=>Object.keys(notes).length<=3200).optional(),
  dismissedSessions:z.array(z.string().regex(/^qf_auto_(codex|gemini)_[0-9a-f]{32}$/)).max(3000).optional(),
  livePlans:z.object({codex:planInfo.optional(),gemini:planInfo.optional()}).optional(),
  subs:z.array(subSchema).max(250),
  projects:z.array(projectSchema).max(2000),
  sessions:z.array(sessionSchema).max(30000),
  changes:z.array(changeSchema).max(20000),
}).refine(d=>[d.subs,d.projects,d.sessions,d.changes,d.subs.flatMap(s=>s.quotas),...d.sessions.map(s=>s.amounts)]
  .every(items=>new Set(items.map(row=>row.id)).size===items.length),'数据含有重复编号')

export type Provider = typeof providers[number]
export type Period = typeof periods[number]
export type Quota = z.infer<typeof quotaSchema>
export type Subscription = z.infer<typeof subSchema>
export type Project = z.infer<typeof projectSchema>
export type Session = z.infer<typeof sessionSchema>
export type Ledger = z.infer<typeof dataSchema>
export type Change = Ledger['changes'][number]
export const emptyLedger = ():Ledger=>({version:1,subs:[],projects:[],sessions:[],changes:[]})
export const uid=()=>crypto.randomUUID()
export const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const round=(v:number)=>Math.round(v*1e6)/1e6
export const digit=(n:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4}).format(n)
export const unitText=(n:number,unit:string)=>digit(n)+(unit==='%'?'%':' '+unit)
// Keep the same precision on the dashboard, in reports and on calendar rows.
export function livePercent(n:number,precise=false){
  const scale=precise?10000:10
  if(n>0&&n<1/scale)return '<'+1/scale+'%'
  if(n<100&&n>100-1/scale)return '>'+digit(100-1/scale)+'%'
  return digit(Math.round(n*scale)/scale)+'%'
}
export function displayPercent(n:number){
  if(n>0 && n<1) return '<1%'
  if(n<100 && n>99) return '>99%'
  return Math.round(n)+'%'
}
