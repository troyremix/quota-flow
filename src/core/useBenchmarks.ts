import {useEffect,useState} from 'react'
import {boardsSchema,intelSchema,mergeBoards,type Board} from './benchmarks'
import {mergeProfiles,type Profile} from './publicModels'
import snapshot from './scoreSnapshot.json'
import {privateSync} from './storage'

type Intel={boards:Board[];profiles:Profile[]}
const key='quotaflow:boards:2'
const initial:Intel={boards:boardsSchema.parse(snapshot),profiles:[]}
let pending:Promise<void>|undefined
let retryAt=0
let last:Intel|undefined
let generation=0
const changed='quotaflow:catalog-expanded'

function saved(){
  try{
    const current=localStorage.getItem(key)
    if(!current){
      const old=boardsSchema.parse(JSON.parse(localStorage.getItem('quotaflow:boards:1')??'[]'))
      return {boards:mergeBoards(initial.boards,old),profiles:[]}
    }
    const snapshot=intelSchema.parse(JSON.parse(current))
    return {boards:mergeBoards(initial.boards,snapshot.boards),profiles:mergeProfiles([],snapshot.profiles)}
  }catch{return initial}
}
export function newModelsAvailable(){
  generation++
  retryAt=0
  window.dispatchEvent(new Event(changed))
}

async function refresh(){
  const started=generation
  const res=await fetch(new URL('api/benchmarks',document.baseURI),{
    headers:{'X-QuotaFlow':'1','X-QuotaFlow-Profiles':'1'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(24000),
  })
  if(!res.ok)throw Error('Model directory temporarily unavailable')
  const raw=await res.json()
  const bundle=intelSchema.parse(Array.isArray(raw)?{boards:raw,profiles:[]}:raw)
  const prior=last??saved()
  if(bundle.boards.length||bundle.profiles.length){
    last={boards:mergeBoards(prior.boards,bundle.boards),profiles:mergeProfiles(prior.profiles,bundle.profiles)}
    try{localStorage.setItem(key,JSON.stringify(last))}catch{/* In-memory results still work. */}
  }
  // A live push can finish before its background fetch. Read that cache
  // again without asking the user to close/reopen a pending card.
  retryAt=started!==generation?0:Date.now()+(bundle.refreshing?6000:bundle.boards.length?3600000:60000)
}
export function useBenchmarks(){
  const [intel,setIntel]=useState<Intel>(()=>privateSync?last??saved():initial)
  useEffect(()=>{
    if(!privateSync)return
    let active=true
    let timer=0
    function schedule(){
      if(!active)return
      window.clearTimeout(timer)
      if(last)setIntel(last)
      timer=window.setTimeout(update,Math.max(1000,retryAt-Date.now()))
    }
    function update(){
      if(!active||document.hidden||!navigator.onLine)return
      if(!pending){
        if(Date.now()<retryAt){schedule();return}
        retryAt=Date.now()+60000
        pending=refresh().catch(()=>{/* Retain verified snapshots offline. */}).finally(()=>{pending=undefined})
      }
      pending.then(schedule)
    }
    update()
    window.addEventListener(changed,update)
    window.addEventListener('online',update)
    document.addEventListener('visibilitychange',update)
    return ()=>{
      active=false
      window.clearTimeout(timer)
      window.removeEventListener(changed,update)
      window.removeEventListener('online',update)
      document.removeEventListener('visibilitychange',update)
    }
  },[])
  return intel
}
