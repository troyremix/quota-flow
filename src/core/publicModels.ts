import {z} from 'zod'
import {modelSpec,type ModelSpec} from './modelSpecs'

// The ID is the join key. Never use the label from a user's agent to construct
// a vendor URL, and never strip terms such as preview, pro, or mini.
const providers={
  OpenAI:{client:'Codex',directory:'openai'},
  Google:{client:'Antigravity CLI',directory:'google'},
  Anthropic:{client:'Claude Code',directory:'anthropic'},
} as const
export function identity(key:string){
  let id=key.toLowerCase()
  if(id.length>96||!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id)||/-latest$/.test(id))return
  const organization=/^(?:gpt-|codex-|o[0-9])/.test(id)?'OpenAI':
    id.startsWith('gemini-')?'Google':id.startsWith('claude-')?'Anthropic':null
  if(!organization)return
  if(organization==='Anthropic')id=id.replace(/^(claude-[a-z]+-\d{1,2})-(\d{1,2})$/,'$1.$2')
  return {id,organization,...providers[organization]} as const
}
export function vendorPage(id:string){
  const model=identity(id)
  if(!model||model.id!==id)throw Error('Invalid model reference')
  if(model.organization==='OpenAI')return 'https://developers.openai.com/api/docs/models/'+id
  if(model.organization==='Google')return 'https://aistudio.google.com/docs/models/'+id
  return 'https://platform.claude.com/docs/en/models/'+id.slice(7).replaceAll('.','-')+'/overview'
}

export const publicID=z.string().max(96).refine(id=>identity(id)?.id===id)
export const inputs=['text','image','audio','video','pdf','docs'] as const
export const tools=['视频理解','网页搜索','代码执行','电脑操作','函数调用'] as const
const unique=(a:string[])=>new Set(a).size===a.length
export const profileSchema=z.strictObject({
  id:publicID,via:z.enum(['official','openrouter']),checked:z.iso.date(),
  inputs:z.array(z.enum(inputs)).min(1).max(inputs.length).refine(unique),
  tools:z.array(z.enum(tools)).max(tools.length).refine(unique),
}).refine(p=>p.via==='official'||(!p.tools.length&&!p.inputs.includes('docs')&&!p.inputs.includes('pdf')))
export const profilesSchema=z.array(profileSchema).max(500).refine(all=>unique(all.map(p=>p.id)))
export type Profile=z.infer<typeof profileSchema>
export function mergeProfiles(prior:Profile[],next:Profile[],now=Date.now()){
  const rows=new Map<string,Profile>()
  for(const item of [...prior,...next]){
    const old=rows.get(item.id)
    if(Date.parse(item.checked)>now||old&&(old.via==='official'&&item.via!=='official'||
      old.via===item.via&&old.checked>item.checked))continue
    rows.set(item.id,item)
  }
  return [...rows.values()].sort((a,b)=>b.checked.localeCompare(a.checked)).slice(0,500)
}

export function lookupSpec(id:string,profiles:Profile[]):ModelSpec|undefined{
  const model=identity(id)
  if(!model)return
  const verified=modelSpec(model.id)
  const found=profiles.find(p=>p.id===model.id)
  if(!found||verified&&found.via!=='official')return verified
  const official=found.via==='official'
  return {id:model.id,name:verified?.name??model.id,organization:model.organization,client:model.client,
    source:official?vendorPage(model.id):'https://openrouter.ai/'+model.directory+'/'+model.id,
    inputs:found.inputs,tools:found.tools,checked:found.checked,via:found.via,
    documents:found.inputs.includes('docs')?'PDF、Office、OpenDocument':undefined}
}
