import {family,modelGroups,type Catalog} from './telemetry'
import type {LiveProvider} from './liveLabels'

const order=['none','minimal','low','medium','high','xhigh','extra','max']
const art=['astra','sol','terra','luna','neon','carbon'] as const
export type Artwork=typeof art[number]
const weight=(level:string)=>order.indexOf(level)<0?order.length:order.indexOf(level)
export function levelName(level:string){
  return level==='xhigh'?'XHigh':level.charAt(0).toUpperCase()+level.slice(1).replaceAll('_',' ')
}

// Matching artwork is decorative. It never decides availability, model IDs or effort support.
function artwork(name:string):Artwork{
  const words=name.toLowerCase().split(/[^a-z0-9]+/)
  return art.find(k=>words.includes(k))??art[[...name].reduce((sum,c)=>(sum*31+c.charCodeAt(0))>>>0,0)%art.length]
}
export function libraryModels(provider:LiveProvider,catalog:Catalog,now:number){
  return modelGroups(provider,catalog,now).map(group=>{
    const variants=group.variants.map(item=>{
      const level=family(provider,item).level.toLowerCase()
      return {...item,level}
    }).sort((a,b)=>weight(a.level)-weight(b.level))
    const levels=[...new Set(variants.flatMap(v=>v.level?[v.level]:v.efforts))]
      .sort((a,b)=>weight(a)-weight(b))
    // Only split an explicit version from the label. A new or unfamiliar label
    // gets its own tile and keeps the complete, unmodified selector name.
    const parts=group.title.match(/^(GPT|Gemini)[- ](\d+(?:\.\d+)*)[- ]([A-Za-z][A-Za-z\d -]*)$/i)
    const version=parts?parts[1]+(parts[1].toLowerCase()==='gpt'?'-':' ')+parts[2]:''
    const series=parts?parts[3]:group.title
    const seriesKey=parts?JSON.stringify([parts[1].toLowerCase(),series.toLowerCase()]):group.key
    return {...group,variants,levels,series,seriesKey,version,art:artwork(series),label:version?version+' '+series:group.title}
  })
}
export type LibraryModel=ReturnType<typeof libraryModels>[number]

export function searchModels(models:LibraryModel[],query:string){
  const tokens=query.trim().toLowerCase().split(/\s+/)
  if(!query.trim())return models
  return models.filter(m=>{
    const text=[m.title,m.label,...m.variants.map(v=>v.id),...m.levels].join(' ').toLowerCase()
    return tokens.every(t=>text.includes(t))
  })
}
export function commonLevels(rows:LibraryModel[]){
  const levels=rows[0]?.levels??[]
  return levels.length&&rows.every(m=>m.levels.join(',')===levels.join(','))?levels:[]
}
export function seriesOf(rows:LibraryModel[]){
  const grouped=new Map<string,LibraryModel[]>()
  for(const m of rows){
    const group=grouped.get(m.seriesKey)??[]
    group.push(m)
    grouped.set(m.seriesKey,group)
  }
  return [...grouped.values()]
}
export function homeModels(rows:LibraryModel[],pins:string[]){
  const selected=pins.flatMap(key=>rows.find(m=>m.key===key)??[])
  if(selected.length)return {pinned:true,items:selected}
  const first=rows.find(m=>m.primary)??rows[0]
  const second=rows.find(m=>m.seriesKey!==first.seriesKey)??rows.find(m=>m!==first)
  return {pinned:false,items:first?(second?[first,second]:[first]):[]}
}
export function togglePin(rows:LibraryModel[],pins:string[],key:string){
  if(pins.includes(key))return pins.filter(k=>k!==key)
  if(!rows.some(m=>m.key===key))return pins
  // Reuse unavailable slots before replacing a visible choice.
  const keep=pins.length===2?pins.find(k=>rows.some(m=>m.key===k))??pins[0]:pins[0]
  return keep?[keep,key]:[key]
}
