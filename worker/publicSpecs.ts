import {z} from 'zod'
import {identity,inputs,mergeProfiles,profileSchema,profilesSchema,publicID,vendorPage,type Profile} from '../src/core/publicModels'
import {modelSpec} from '../src/core/modelSpecs'
import {bounded} from './github-client'

// The discovery job accepts no tenant data. Both the index URLs and the order
// in which public pages are checked are independent of any user's model list.
const indexes={
  OpenAI:'https://developers.openai.com/api/docs/models.md',
  Google:'https://aistudio.google.com/docs/models',
  Anthropic:'https://platform.claude.com/docs/en/models/overview.md',
}
const directory='https://openrouter.ai/api/v1/models'
type Vendor=keyof typeof indexes
const vendors=Object.keys(indexes) as Vendor[]
export const directorySchema=z.strictObject({
  profiles:profilesSchema,
  // A short queue of IDs published by the vendors, including the last attempt.
  pages:z.array(z.strictObject({id:publicID,tried:z.number().int().nonnegative()})).max(360),
})
export type Directory=z.infer<typeof directorySchema>
export const emptyDirectory=():Directory=>({profiles:[],pages:[]})

export function publishedIDs(provider:Vendor,body:string){
  const matches=provider==='OpenAI'?body.matchAll(/\]\(\/api\/docs\/models\/([a-z0-9.-]+)\.md\)/g):
    provider==='Google'?body.matchAll(/\]\(\/docs\/models\/(gemini-[a-z0-9.-]+)\)/g):
      body.matchAll(/\]\(https:\/\/platform\.claude\.com\/docs\/en\/models\/([a-z0-9.-]+)\/overview\)/g)
  const ids=new Set<string>()
  for(const [,slug] of matches){
    const m=identity(provider==='Anthropic'?'claude-'+slug:slug)
    if(!m||m.organization!==provider)continue
    if(modelSpec(m.id))continue
    ids.add(m.id)
    if(ids.size===120)break
  }
  return [...ids]
}

// Treat the input field as a closed vocabulary. Never infer video or audio
// from an output type, a general product description or a tool example.
function parseInputs(field:string){
  const docs=/\(PDF, Office, OpenDocument\)/i.test(field)
  const words=field.replace(/\[Documents\]\([^)]*\)/gi,'Documents').replace(/\(PDF, Office, OpenDocument\)/gi,'')
    .toLowerCase().split(/\s*(?:,|\band\b)\s*/).map(s=>s.trim()).filter(Boolean)
  const accepted=new Set<string>()
  for(const word of words){
    if(word==='documents'&&docs)accepted.add('docs')
    else if(word==='images')accepted.add('image')
    else if(['text','audio','image','video','pdf'].includes(word))accepted.add(word)
    else return []
  }
  return inputs.filter(k=>accepted.has(k))
}

export function readOfficial(id:string,doc:string,checked:string):Profile|undefined{
  const model=identity(id)
  if(!model||model.id!==id)return
  let field:string|undefined
  const tools:Profile['tools']=[]
  if(model.organization==='OpenAI'){
    if(doc.match(/^Model ID: `([^`\n]+)`/m)?.[1]!==id)return
    field=doc.match(/^- Input modalities: ([^\n]+)/m)?.[1]
    const declared=doc.split(/^## /m).filter(s=>/^Supported (?:tools|features)\s*[\r\n]/.test(s)).join('\n')
    const list=new Set([...declared.matchAll(/^- ([a-z_]+)\s*$/gm)].map(m=>m[1]))
    if(list.has('video_read'))tools.push('视频理解')
    if(list.has('web_search'))tools.push('网页搜索')
    if(list.has('code_interpreter'))tools.push('代码执行')
    if(list.has('computer_use'))tools.push('电脑操作')
    if(list.has('function_calling'))tools.push('函数调用')
  }else if(model.organization==='Google'){
    const table=doc.split(/<table\b/i).find(t=>t.split('</table>')[0].match(/Model code\s*<\/th>\s*<th>\s*`([^`\n]+)`/i)?.[1]===id)?.split('</table>')[0]
    if(!table)return
    field=table.match(/\*\*Inputs?\*\*\s*([^\r\n]+)\s+\*\*Outputs?\*\*/i)?.[1]
    const list=new Set([...table.matchAll(/\[\*\*([^*\n]+)\*\*\]\([^\n)]*\)\s+[Ss]upported\b/g)].map(m=>m[1]))
    if(list.has('Grounding with Google Search'))tools.push('网页搜索')
    if(list.has('Function calling'))tools.push('函数调用')
    if(list.has('Code execution'))tools.push('代码执行')
    if(list.has('Computer use'))tools.push('电脑操作')
  }else{
    if(doc.match(/^Model ID: `([^`\n]+)`/m)?.[1]!==id.replaceAll('.','-'))return
    field=doc.match(/^\| Input → output \| ([^|→\n]+) → /m)?.[1]
  }
  if(!field)return
  return profileSchema.safeParse({id,via:'official',checked,inputs:parseInputs(field),tools}).data
}

export function readDirectory(json:string,checked:string){
  const data=JSON.parse(json).data
  if(!Array.isArray(data))throw Error('Missing public directory')
  const byID=new Map<string,Profile|null>()
  for(const entry of data){
    const [provider,key,...tail]=typeof entry?.id==='string'?entry.id.split('/'):[]
    const m=key&&identity(key)
    const modes=entry?.architecture?.input_modalities
    if(tail.length||!m||m.id!==key||m.directory!==provider||modelSpec(key)||!Array.isArray(modes))continue
    // The generic "file" modality is ambiguous. Only show explicitly named types.
    const profile=profileSchema.safeParse({id:key,via:'openrouter',checked,tools:[],
      inputs:inputs.filter(k=>['text','image','audio','video'].includes(k)&&modes.includes(k))}).data
    if(profile)byID.set(key,byID.has(key)?null:profile)
  }
  return [...byID.values()].flatMap(p=>p?[p]:[]).slice(0,350)
}

async function download(url:string){
  const json=url===directory
  const res=await fetch(url,{headers:{Accept:json?'application/json':'text/markdown,text/plain','User-Agent':'QuotaFlow/2.3 (+https://github.com/troyremix/quota-flow)'},
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4000)})
  if(!res.ok){await res.body?.cancel();throw Error('Model catalogue unavailable')}
  return bounded(res,json?3500000:600000)
}
const day=86400000
// On a cold catalogue, review general-purpose agent models before specialist
// ones. All newly listed IDs still take priority over previously queued IDs.
const specialist=(id:string)=>Number(/-(?:realtime|audio|image|live|tts|embedding|transcribe|translate|banana|robotics|oss)(?:-|$)/.test(id))
export async function discoverSpecs(previous:Directory,now:number){
  const checked=new Date(now).toISOString().slice(0,10)
  const local=new Map(previous.pages.map(row=>[row.id,row.tried]))
  const specs=new Map(previous.profiles.map(p=>[p.id,p]))
  const catalog=download(directory).then(body=>readDirectory(body,checked)).catch(():Profile[]=>[])
  const queue=await Promise.all(vendors.map(async provider=>{
    const old=previous.pages.filter(row=>identity(row.id)?.organization===provider)
    const ids=await download(indexes[provider]).then(body=>publishedIDs(provider,body)).catch(()=>[])
    const pages=ids.length?ids.map(id=>({id,tried:local.get(id)??0})):old
    // Prioritize additions, then rotate older and previously failed lookups.
    const due=pages.filter(p=>{
      const known=specs.get(p.id)
      return !p.tried||now-p.tried>=(known?.via==='official'?7*day:day)
    }).sort((a,b)=>Number(local.has(a.id))-Number(local.has(b.id))||a.tried-b.tried||specialist(a.id)-specialist(b.id))
    return {pages,todo:due.slice(0,2),backlog:due.length>2,failed:!ids.length}
  }))
  const collected=await catalog
  const missingDirectory=!collected.length
  const todo=queue.flatMap(q=>q.todo)
  for(let i=0;i<todo.length;i+=3){
    await Promise.all(todo.slice(i,i+3).map(async page=>{
      page.tried=now
      const url=vendorPage(page.id)+(identity(page.id)?.organization==='Google'?'':'.md')
      const next=await download(url).then(doc=>readOfficial(page.id,doc,checked)).catch(()=>undefined)
      if(next)collected.push(next)
    }))
  }
  const profiles=mergeProfiles(previous.profiles,collected,now)
  return {
    data:directorySchema.parse({profiles,pages:queue.flatMap(q=>q.pages)}),
    retrySoon:queue.some(q=>q.failed||q.backlog)||missingDirectory,
  }
}
