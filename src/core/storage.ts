import {openDB, type DBSchema} from 'idb'
import {sampleData} from './demo'
import {dataSchema,emptyLedger,uid,type Ledger} from './schema'

export const privateSync = import.meta.env.VITE_PRIVATE_SYNC==='true' || document.querySelector('meta[name=quotaflow-sync]')?.getAttribute('content')==='account'
export type Space='personal'|'demo'
export type Doc={ledger:Ledger;rev:number; dirty:boolean; stamp:string;lastSync:number}
export type Book={personal:Doc;demo:Doc;active:Space}

interface StorageDB extends DBSchema {
  books:{key:Space;value:Doc}
  prefs:{key:'active';value:Space}
}
const dbName='quota-flow'+new URL('./',location.href).pathname
const connection=openDB<StorageDB>(dbName,1,{upgrade(db){
  db.createObjectStore('books')
  db.createObjectStore('prefs')
}})
const init=(data:Ledger):Doc=>({ledger:data,rev:0,dirty:false,stamp:uid(),lastSync:0})

export async function readBook(){
  const db=await connection
  const tx=db.transaction(['books','prefs'],'readwrite')
  const [d,p,a]=await Promise.all([tx.objectStore('books').get('demo'),tx.objectStore('books').get('personal'),tx.objectStore('prefs').get('active')])
  const demo=d||init(sampleData(Date.now()))
  const personal=p||init(emptyLedger())
  if(!d) await tx.objectStore('books').put(demo,'demo')
  if(!p) await tx.objectStore('books').put(personal,'personal')
  await tx.done
  return {demo,personal,active:a||(privateSync?'personal':'demo')} as Book
}

export async function selectSpace(active:Space){
  const db=await connection
  await db.put('prefs',active,'active')
}

export async function storeDoc(space:Space,prev:Doc,patch:Partial<Doc>){
  const db=await connection
  const tx=db.transaction('books','readwrite')
  const latest=await tx.store.get(space)
  if(latest?.stamp!==prev.stamp){
    await tx.done
    throw new Error('另一窗口已更新数据，请刷新后重试')
  }
  const next={...prev,...patch,stamp:uid()}
  await tx.store.put(next,space)
  await tx.done
  return next
}

export class SizeLimitError extends Error {}
export type Remote={rev:number;ledger:Ledger|null}
export async function syncDoc(doc:Doc,force?:'local'|'remote'):Promise<Remote & {conflict?:boolean}>{
  if(!privateSync) throw new Error('当前版本使用本机存储')
  const headers={'Content-Type':'application/json','X-QuotaFlow':'1'}
  const endpoint=new URL('api/ledger',document.baseURI)
  const options:RequestInit={cache:'no-store',headers,redirect:'error',signal:AbortSignal.timeout(14000)}
  let rev=doc.rev
  const read=async()=>{
    const probe=!doc.dirty&&!force&&doc.rev>0
    const res=await fetch(endpoint,probe?{...options,headers:{...headers,'X-QuotaFlow-Revision':String(doc.rev)}}:options)
    if(!res.ok) throw new Error('无法连接到个人空间')
    const obj=await res.json()
    if(!Number.isSafeInteger(obj.rev)||obj.rev<0) throw new Error('云端版本异常')
    if(probe&&obj.unchanged===true&&obj.rev===doc.rev)return {rev:doc.rev,ledger:doc.ledger}
    if(obj.rev>0&&!obj.ledger)throw new Error('云端数据异常')
    return {rev:obj.rev as number,ledger:obj.ledger?dataSchema.parse(obj.ledger):null}
  }
  if(force==='remote'||(!doc.dirty&&!force))return read()
  if(force==='local') rev=(await read()).rev
  const res=await fetch(endpoint,{...options,method:'PUT',body:JSON.stringify({rev,ledger:doc.ledger})})
  if(res.status===409){
    const remote=await read()
    if(JSON.stringify(remote.ledger)===JSON.stringify(doc.ledger)) return remote
    return {...remote,conflict:true}
  }
  if(res.status===413)throw new SizeLimitError()
  if(!res.ok || (await res.json()).rev!==rev+1) throw new Error('未能保存到个人空间')
  return {rev:rev+1,ledger:doc.ledger}
}

export const download=(file:File)=>{
  const url=URL.createObjectURL(file)
  const a=document.createElement('a')
  a.download=file.name
  a.href=url
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),15000)
}

export function backupFile(ledger:Ledger){
  const date=new Date().toISOString().slice(0,10)
  return new File([JSON.stringify(ledger,null,2)],'QuotaFlow-'+date+'.json',{type:'application/json'})
}

export async function readBackup(file:File){
  if(file.size>30*1024*1024) throw new Error('备份超过 30 MB')
  try{
    const imported=dataSchema.parse(JSON.parse(await file.text()))
    return {...imported,sessions:imported.sessions.sort((a,b)=>b.at-a.at)}
  }catch{throw new Error('备份文件格式不正确。请使用 QuotaFlow 导出的 JSON 文件。')}
}
