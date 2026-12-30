import {boardSchema,categories,type Category,type Board} from '../src/core/benchmarks'
import type {Database} from './api'
import {readBoard} from './scoreSource'

const hour=3600000
// Fetch fixed public tables only. Do not send a selected model or any request
// headers from the browser to either publisher.
export async function cachedBoard(db:Database,category:Category,now:number){
  const key='v1/'+category
  const saved=await db.prepare('SELECT retry_at,snapshot FROM benchmark_cache WHERE category=?').bind(key)
    .first<{retry_at:number;snapshot:string|null}>()
  let previous:Board|undefined
  if(saved?.snapshot){
    try{
      const b=boardSchema.parse(JSON.parse(saved.snapshot))
      if(b.category===category&&Date.parse(b.date)<=now)previous=b
    }catch{/* Refresh a malformed cache entry. */}
  }
  if(saved&&saved.retry_at>now)return previous
  const claim=await db.prepare('INSERT INTO benchmark_cache(category,retry_at) VALUES(?,?) ON CONFLICT(category) DO UPDATE SET retry_at=excluded.retry_at WHERE retry_at<=?')
    .bind(key,now+hour,now).run()
  if(!claim.meta.changes)return previous
  try{
    const next=await readBoard(category)
    if(Date.parse(next.date)>now||previous&&next.date<previous.date)return previous
    await db.prepare('UPDATE benchmark_cache SET retry_at=?,snapshot=? WHERE category=?')
      .bind(now+24*hour,JSON.stringify(next),key).run()
    return next
  }catch{return previous}
}

export async function benchmarksAPI(req:Request,db:Database,now=Date.now()){
  if(!req.headers.get('oai-authenticated-user-id'))return new Response(null,{status:401})
  if(req.headers.get('X-QuotaFlow')!=='1')return new Response(null,{status:403})
  if(req.method!=='GET')return new Response(null,{status:405})
  if(new URL(req.url).search)return new Response(null,{status:400})
  const boards:Board[]=[]
  // Limit simultaneous external connections and keep a failed source isolated.
  for(let i=0;i<categories.length;i+=4){
    const batch=await Promise.allSettled(categories.slice(i,i+4).map(c=>cachedBoard(db,c,now)))
    for(const result of batch)if(result.status==='fulfilled'&&result.value)boards.push(result.value)
  }
  return Response.json(boards,{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
}
