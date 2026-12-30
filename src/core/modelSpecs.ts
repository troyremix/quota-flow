// Explicit product IDs only. Do not infer support from the artwork, a display
// name, or another release in the same family. Sources are linked on each card.
export const inputLabels={text:'文本',image:'图像',audio:'音频',video:'视频',pdf:'PDF',docs:'文档'}
export type InputKind=keyof typeof inputLabels
export type ModelSpec={
  id:string
  name:string
  organization:'OpenAI'|'Google'|'Anthropic'
  client:'Codex'|'Antigravity CLI'|'Claude Code'
  source:string
  inputs:InputKind[]
  tools:string[]
  documents?:string
}
const specs=new Map<string,ModelSpec>()
function register(s:ModelSpec,...aliases:string[]){
  for(const id of [s.id,...aliases])specs.set(id,s)
}

export const specsChecked='2026-12-30'
for(const name of [
  'GPT-6.3 Astra','GPT-6.2 Astra','GPT-6.2 Sol','GPT-6.1 Sol','GPT-6.1 Terra',
  'GPT-6 Astra','GPT-6 Sol','GPT-6 Luna','GPT-5.6 Sol','GPT-5.6 Terra','GPT-5.6 Luna',
  'GPT-5.5','GPT-5.4','GPT-5.4 mini','GPT-5.3-Codex','GPT-5.2',
]){
  const id=name.toLowerCase().replaceAll(' ','-')
  const audio=id==='gpt-6.3-astra'
  const tools=['网页搜索']
  if(id!=='gpt-5.3-codex')tools.push('代码执行')
  if(id!=='gpt-5.2'&&id!=='gpt-5.3-codex')tools.push('电脑操作')
  if(audio)tools.unshift('视频理解')
  tools.push('函数调用')
  register({id,name,organization:'OpenAI',client:'Codex',source:'https://developers.openai.com/api/docs/models/'+id,
    inputs:audio?['text','image','audio']:['text','image'],tools})
}
for(const name of [
  'Gemini 4 Carbon','Gemini 4 Neon','Gemini 4 Hydrogen','Gemini 4 Argon','Gemini Helium',
  'Gemini 3.8 Flash','Gemini 3.7 Flash','Gemini 3.6 Flash','Gemini 3.5 Flash','Gemini 3.1 Pro Preview',
]){
  const id=name.toLowerCase().replaceAll(' ','-')
  const docs=name.startsWith('Gemini 4 ')||name==='Gemini Helium'
  const tools=['网页搜索','函数调用','代码执行']
  if(id!=='gemini-3.1-pro-preview')tools.push('电脑操作')
  register({id,name,organization:'Google',client:'Antigravity CLI',source:'https://aistudio.google.com/docs/models/'+id,
    inputs:['text','image','audio','video',docs?'docs':'pdf'],tools,
    documents:docs?'PDF、Office、OpenDocument':undefined})
}
for(const name of ['Claude Opus 5.5','Claude Sonnet 5.5','Claude Opus 5.6','Claude Sonnet 5.6']){
  const id=name.toLowerCase().replaceAll(' ','-')
  const apiId=id.replace('.','-')
  register({id,name,organization:'Anthropic',client:'Claude Code',
    source:'https://platform.claude.com/docs/en/models/'+apiId.slice(7)+'/overview',
    inputs:['text','image'],tools:[]},apiId)
}

export const supportedSpecs=[...new Set(specs.values())]
export function modelSpec(key:string){
  return specs.get(key.toLowerCase())
}
