import {z} from 'zod'
import {publicID,profilesSchema} from './publicModels'

export const categories=['text','coding','math','chinese','vision','document','terminal'] as const
export type Category=typeof categories[number]
export const subjects:Record<Category,string>={
  text:'文本对话',coding:'编程',math:'数学',chinese:'中文',vision:'图像理解',document:'文档理解',terminal:'任务完成率',
}
export const terminalTitle='Terminal-Bench 4.1'
export function boardURL(category:Category){
  if(category==='terminal')return 'https://www.tbench.ai/'
  const path=['coding','math','chinese'].includes(category)?'text/'+category:category
  return 'https://arena.ai/leaderboard/chat/'+path
}
export const effortNames=['','none','minimal','low','medium','high','xhigh','max'] as const
const number=z.number().int().positive().max(100000)
const result=z.strictObject({
  id:publicID,level:z.enum(effortNames),score:z.number().min(0).max(10000),
  rank:number,samples:z.number().int().positive().max(100000000),
  range:z.tuple([number,number]).optional(),margin:z.number().min(0).max(100).optional(),
})
export const boardSchema=z.strictObject({
  category:z.enum(categories),date:z.iso.date(),total:number,rows:z.array(result).min(1).max(350),
}).refine(board=>{
  const seen=new Set<string>()
  return board.rows.length<=board.total&&board.rows.every(r=>{
    const key=r.id+'/'+r.level
    if(seen.has(key)||r.rank>board.total)return false
    seen.add(key)
    if(board.category==='terminal')return r.score<=100&&!r.range
    return r.score>0&&r.margin===undefined&&!!r.range&&r.range[0]<=r.rank&&r.rank<=r.range[1]&&r.range[1]<=board.total
  })
})
export const boardsSchema=z.array(boardSchema).max(categories.length)
  .refine(rows=>new Set(rows.map(r=>r.category)).size===rows.length)
export const intelSchema=z.strictObject({boards:boardsSchema,profiles:profilesSchema,refreshing:z.boolean().optional()})
export type Board=z.infer<typeof boardSchema>
export type Rating=z.infer<typeof result>

// Keep the complete board for one date. Never graft an older result onto a
// newer denominator or keep displaying a model that has left that leaderboard.
export function mergeBoards(existing:Board[],updates:Board[],now=Date.now()){
  const map=new Map(existing.map(board=>[board.category,board]))
  for(const board of updates){
    if(Date.parse(board.date)>now||board.date<(map.get(board.category)?.date??''))continue
    map.set(board.category,board)
  }
  return categories.flatMap(category=>map.get(category)??[])
}

export function scoresFor(boards:Board[],id:string,selected=''){
  return boards.flatMap(board=>{
    const rows=board.rows.filter(row=>row.id===id)
    // Prefer a requested variant, then the highest published effort, never
    // the best score. Other published efforts remain visible in the source notes.
    const weight=(r:Rating)=>selected&&r.level===selected?100:effortNames.indexOf(r.level)
    rows.sort((a,b)=>weight(b)-weight(a))
    return rows.length?[{...board,rows,main:rows[0]}]:[]
  })
}
export type Score=ReturnType<typeof scoresFor>[number]
