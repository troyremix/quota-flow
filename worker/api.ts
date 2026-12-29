import {dataSchema} from '../src/core/schema'

interface Query {
  bind(...params:(string|number)[]):Query
  first<T>():Promise<T|null>
  run():Promise<{meta:{changes:number}}>
}
export type Database={prepare(sql:string):Query}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'oai-authenticated-user-id'
}})

export async function ledgerAPI(request:Request,db:Database){
  // These identity headers must be supplied by a trusted Sites gateway.
  const owner=request.headers.get('oai-authenticated-user-id')
  if(!owner) return reply({error:'Authentication required'},401)
  if(request.headers.get('X-QuotaFlow')!=='1')return reply({error:'Missing app header'},403)
  if(request.method==='GET'){
    const row=await db.prepare('SELECT revision, document FROM ledgers WHERE owner = ?').bind(owner).first<{revision:number;document:string}>()
    return row?reply({rev:row.revision,ledger:JSON.parse(row.document)}):reply({rev:0,ledger:null})
  }
  if(request.method!=='PUT') return reply({error:'Method not allowed'},405)
  if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Origin mismatch'},403)
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'Invalid content type'},415)
  const bytes=await request.arrayBuffer()
  if(bytes.byteLength>1750000)return reply({error:'Too large'},413)
  const payload=JSON.parse(new TextDecoder().decode(bytes))
  const rev=payload?.rev
  const parsed=dataSchema.safeParse(payload?.ledger)
  if(!Number.isSafeInteger(rev)||rev<0||!parsed.success)return reply({error:'Invalid data'},400)
  const document=JSON.stringify(parsed.data)
  const result=rev===0?
    await db.prepare('INSERT INTO ledgers (owner, revision, document, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(owner) DO NOTHING')
      .bind(owner,document,Date.now()).run():
    await db.prepare('UPDATE ledgers SET document=?, revision=revision+1, updated_at=? WHERE owner=? AND revision=?')
      .bind(document,Date.now(),owner,rev).run()
  return result.meta.changes===1?reply({rev:rev+1}):reply({error:'Newer data exists'},409)
}
