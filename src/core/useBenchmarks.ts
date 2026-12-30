import {useEffect,useState} from 'react'
import {boardsSchema,mergeBoards,type Board} from './benchmarks'
import snapshot from './scoreSnapshot.json'
import {privateSync} from './storage'

const key='quotaflow:boards:1'
const initial=boardsSchema.parse(snapshot)
let pending:Promise<Board[]>|undefined
let retryAt=0
let last:Board[]|undefined
function saved(){
  try{return mergeBoards(initial,boardsSchema.parse(JSON.parse(localStorage.getItem(key)??'[]')))}
  catch{return initial}
}
async function refresh(){
  const res=await fetch(new URL('api/benchmarks',document.baseURI),{
    headers:{'X-QuotaFlow':'1'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000),
  })
  if(!res.ok)throw Error('Leaderboard temporarily unavailable')
  const boards=boardsSchema.parse(await res.json())
  const merged=mergeBoards(last??saved(),boards)
  if(boards.length){
    last=merged
    try{localStorage.setItem(key,JSON.stringify(merged))}catch{/* In-memory results still work. */}
    retryAt=Date.now()+3600000
  }
  return merged
}
export function useBenchmarks(){
  const [boards,setBoards]=useState(()=>privateSync?last??saved():initial)
  useEffect(()=>{
    if(!privateSync)return
    let active=true
    function update(){
      if(document.hidden||!navigator.onLine||(!pending&&Date.now()<retryAt))return
      if(!pending){
        retryAt=Date.now()+60000
        pending=refresh().finally(()=>{pending=undefined})
      }
      pending.then(b=>{if(active)setBoards(b)}).catch(()=>{/* Keep the dated snapshot. */})
    }
    update()
    window.addEventListener('online',update)
    document.addEventListener('visibilitychange',update)
    return ()=>{
      active=false
      window.removeEventListener('online',update)
      document.removeEventListener('visibilitychange',update)
    }
  },[])
  return boards
}
