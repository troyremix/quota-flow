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

const maxRow=1750000
const maxBody=8*1024*1024

// D1 bounds each row. Compact long histories without breaking existing
// uncompressed documents. Compression takes place on the server only.
async function storedDocument(document:string){
  const bytes=new TextEncoder().encode(document)
  if(bytes.length<=maxRow)return document
  const compressed=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  const result=new Uint8Array(await new Response(compressed).arrayBuffer())
  if(result.byteLength*4/3+4>maxRow)return null
  let text=''
  for(let i=0;i<result.length;i+=8192)text+=String.fromCharCode(...result.subarray(i,i+8192))
  return 'gz:'+btoa(text)
}

async function loadDocument(document:string){
  if(!document.startsWith('gz:'))return JSON.parse(document)
  const bytes=Uint8Array.from(atob(document.slice(3)),x=>x.charCodeAt(0))
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
}

export async function ledgerAPI(request:Request,db:Database){
  // These identity headers must be supplied by a trusted Sites gateway.
  const owner=request.headers.get('oai-authenticated-user-id')
  if(!owner) return reply({error:'Authentication required'},401)
  if(request.headers.get('X-QuotaFlow')!=='1')return reply({error:'Missing app header'},403)
  if(request.method==='GET'){
    const tag=request.headers.get('X-QuotaFlow-Revision')
    if(tag&&/^[1-9][0-9]*$/.test(tag)){
      const head=await db.prepare('SELECT revision FROM ledgers WHERE owner = ?').bind(owner).first<{revision:number}>()
      if(head && head.revision===Number(tag))return reply({rev:head.revision,unchanged:true})
    }
    const row=await db.prepare('SELECT revision, document FROM ledgers WHERE owner = ?').bind(owner).first<{revision:number;document:string}>()
    return row?reply({rev:row.revision,ledger:await loadDocument(row.document)}):reply({rev:0,ledger:null})
  }
  if(request.method!=='PUT') return reply({error:'Method not allowed'},405)
  if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Origin mismatch'},403)
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'Invalid content type'},415)
  if(Number(request.headers.get('Content-Length'))>maxBody)return reply({error:'Too large'},413)
  const bytes=await request.arrayBuffer()
  if(bytes.byteLength>maxBody)return reply({error:'Too large'},413)
  const payload=JSON.parse(new TextDecoder().decode(bytes))
  const rev=payload?.rev
  const parsed=dataSchema.safeParse(payload?.ledger)
  if(!Number.isSafeInteger(rev)||rev<0||!parsed.success)return reply({error:'Invalid data'},400)
  const document=await storedDocument(JSON.stringify(parsed.data))
  if(!document)return reply({error:'Too large'},413)
  const result=rev===0?
    await db.prepare('INSERT INTO ledgers (owner, revision, document, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(owner) DO NOTHING')
      .bind(owner,document,Date.now()).run():
    await db.prepare('UPDATE ledgers SET document=?, revision=revision+1, updated_at=? WHERE owner=? AND revision=?')
      .bind(document,Date.now(),owner,rev).run()
  return result.meta.changes===1?reply({rev:rev+1}):reply({error:'Newer data exists'},409)
}
