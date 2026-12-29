import type {Provider, Subscription} from './schema'
import {makeQuota} from './quota'

export const catalog:Record<Provider,{name:string;plan:string;color:string;url?:string}>={
  claude:{name:'Claude Code',plan:'Max 5x',color:'#e67d50',url:'https://claude.ai/settings/usage'},
  codex:{name:'Codex',plan:'ChatGPT Plus',color:'#4986ff',url:'https://chatgpt.com/codex/settings/usage'},
  chatgpt:{name:'ChatGPT',plan:'Plus',color:'#16ae87',url:'https://chatgpt.com/'},
  gemini:{name:'Gemini',plan:'Google AI Pro',color:'#548cff',url:'https://gemini.google.com/'},
  cursor:{name:'Cursor',plan:'Pro',color:'#46516a',url:'https://cursor.com/dashboard'},
  copilot:{name:'GitHub Copilot',plan:'Pro',color:'#9265f8',url:'https://github.com/settings/copilot'},
  deepseek:{name:'DeepSeek',plan:'API',color:'#476eff',url:'https://platform.deepseek.com/'},
  kimi:{name:'Kimi',plan:'会员',color:'#2f82f6',url:'https://www.kimi.com/'},
  perplexity:{name:'Perplexity',plan:'Pro',color:'#24a3a7',url:'https://www.perplexity.ai/'},
  grok:{name:'Grok',plan:'SuperGrok',color:'#364059',url:'https://grok.com/'},
  qwen:{name:'通义千问',plan:'',color:'#8165f6'},
  doubao:{name:'豆包',plan:'',color:'#4276ef'},
  opencode:{name:'OpenCode',plan:'',color:'#667087'},
  windsurf:{name:'Windsurf',plan:'Pro',color:'#15b5a9'},
  trae:{name:'Trae',plan:'Pro',color:'#25aa73'},
  mistral:{name:'Le Chat',plan:'Pro',color:'#f7a129'},
  zhipu:{name:'智谱 GLM',plan:'Coding Plan',color:'#4074ff'},
  custom:{name:'自定义',plan:'',color:'#6b75dc'},
}

export function preset(provider:Provider,now:number):Subscription{
  const info=catalog[provider]
  const mult=provider==='claude'||provider==='codex'
  const quotas=mult ? [makeQuota('hours',now),makeQuota('week',now,'每周额度')] :
    [makeQuota(provider==='gemini'?'day':provider==='chatgpt'?'hours':provider==='custom'?'manual':'month',now,undefined,3)]
  return {id:crypto.randomUUID(),name:provider==='custom'?'':info.name,provider,plan:info.plan,price:null,currency:'USD',billing:'month',paused:false,createdAt:now,quotas}
}
