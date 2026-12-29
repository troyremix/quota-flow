import type {LiveStatus,LiveWindow} from './live'

export const providersLive=['codex','gemini'] as const
export type LiveProvider=typeof providersLive[number]
export const SYNC_MS=60000
export const providerName=(p:LiveProvider)=>p==='codex'?'Codex':'Google AI'
export const groupName=(id:string)=>({
  codex:'Codex',spark:'Spark',review:'代码审查',gemini:'Gemini','third-party':'第三方模型'
} as Record<string,string>)[id]||'模型组 '+id.replace('extra','')
export function windowName(w:Pick<LiveWindow,'minutes'|'id'>){
  const span=w.minutes
  if(!span)return w.id==='primary'?'当前额度':w.id==='secondary'?'第二额度':'额度 '+w.id.replace(/^limit/,'')
  if(span===10080)return '每周'
  if(span===1440)return '每日'
  return span%60===0?span/60+' 小时':span+' 分钟'
}
export const liveError:Record<LiveStatus,string>={
  ok:'已同步',missing:'电脑未找到命令行工具',login:'需要在电脑上重新登录',timeout:'平台查询超时',
  start:'命令行工具未能启动',access:'系统或平台拒绝访问',network:'无法连接额度服务',config:'客户端配置有误',
  handshake:'Codex 初始化失败',account:'当前登录方式不支持订阅额度',response:'平台没有返回有效读数',
  unavailable:'平台没有返回可用额度',format:'请检查命令行工具版本',failed:'查询失败，请检查登录和网络',busy:'平台限制查询频率，稍后重试',
}
