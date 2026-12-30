import {boardSchema,boardURL,terminalTitle,type Category} from '../src/core/benchmarks'
import {supportedSpecs} from '../src/core/modelSpecs'
import {bounded} from './github-client'

// Both sites serialize their published tables as JSON in page data. Read only
// literal JSON chunks. Neither page scripts nor markup are evaluated/rendered.
function tableData(page:string){
  const chunks:string[]=[]
  for(const m of page.matchAll(/<script[^>]*>self\.__next_f\.push\((\[1,.*?\])\)<\/script>/g)){
    const [,value]=JSON.parse(m[1])
    if(typeof value==='string')chunks.push(value)
  }
  return chunks.join('')
}
function extract(data:string,start:string,end:string){
  const from=data.indexOf(start)
  const to=data.indexOf(end,from+start.length)
  if(from<0||to<0)throw Error('Missing public leaderboard')
  return JSON.parse(data.slice(from,to))
}
function instant(date:string){
  if(!Number.isFinite(Date.parse(date)))throw Error('Missing leaderboard date')
  return new Date(date).toISOString().slice(0,10)
}
type ArenaRow={modelOrganization:string;modelDisplayName:string;rating:number;rank:number;votes:number;rankUpper:number;rankLower:number}
function parseArena(data:string,category:Exclude<Category,'terminal'>){
  const arena=['vision','document'].includes(category)?category:'text'
  const slug=category===arena?'overall':category
  const board=extract(data,'{"arenaSlug":"'+arena+'","leaderboardSlug":"'+slug+'"',',"plots":')
  const entries:ArenaRow[]=board.entries
  if(board.params.category!==slug||board.params.styleControl!==(category!=='document')||entries.length!==board.totalModels)
    throw Error('Arena category or sample size changed')
  const rows=entries.flatMap(r=>{
    const match=/^(.+?)(?: \((None|Minimal|Low|Medium|High|xHigh|Max)\))?$/i.exec(r.modelDisplayName)
    const spec=match&&supportedSpecs.find(s=>s.organization===r.modelOrganization&&s.name.toLowerCase()===match[1].toLowerCase())
    if(!match||!spec)return []
    return [{id:spec.id,level:match[2]?.toLowerCase()??'',rank:r.rank,range:[r.rankUpper,r.rankLower],
      score:r.rating,samples:r.votes}]
  })
  return boardSchema.parse({category,date:instant(board.voteCutoffISOString),total:board.totalModels,rows})
}
type Trial={
  rank:number;status:string;leaderboard_id:string
  metadata:{model_display:{label:string};model_org:{label:string};agent_display:{label:string};reasoning_effort?:string}
  metrics:{accuracy:number;n_trials:number;accuracy_ci95_half_width?:number}
}
function parseTerminal(data:string){
  const {leaderboard,rows:all}=extract(data,'{"leaderboard":{"id":','\n')
  // The site can change the benchmark on its home page. A different task
  // suite must not silently replace the published version or its denominator.
  if(leaderboard.title!==terminalTitle||leaderboard.package!=='terminal-bench/terminal-bench'||
    leaderboard.visibility!=='public'||!all.every((r:Trial)=>r.leaderboard_id===leaderboard.id&&r.status==='display'))
    throw Error('Terminal-Bench edition changed')
  const rows=all.flatMap((r:Trial)=>{
    const m=r.metadata
    const spec=supportedSpecs.find(s=>s.organization===m.model_org.label&&s.client===m.agent_display.label&&
      s.name.replace(/^Claude /,'').toLowerCase()===m.model_display.label.toLowerCase())
    if(!spec)return []
    return [{id:spec.id,level:m.reasoning_effort?.toLowerCase()??'',rank:r.rank,
      score:r.metrics.accuracy,samples:r.metrics.n_trials,margin:r.metrics.accuracy_ci95_half_width}]
  })
  return boardSchema.parse({category:'terminal',date:instant(leaderboard.updated_at),total:all.length,rows})
}
export function parseScores(page:string,category:Category){
  const data=tableData(page)
  return category==='terminal'?parseTerminal(data):parseArena(data,category)
}
export async function readBoard(category:Category){
  const res=await fetch(boardURL(category),{
    redirect:'error',credentials:'omit',signal:AbortSignal.timeout(7000),
    headers:{Accept:'text/html','User-Agent':'QuotaFlow/2.2 (+https://github.com/troyremix/quota-flow)'},
  })
  if(!res.ok){await res.body?.cancel();throw Error('Leaderboard unavailable: '+res.status)}
  return parseScores(await bounded(res,2400000),category)
}
