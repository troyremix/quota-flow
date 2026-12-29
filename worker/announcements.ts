import {official,newsResponse,type Announcement} from '../src/core/news'
import type {LiveProvider} from '../src/core/liveLabels'
import type {Database} from './api'
import {bounded} from './github-client'

export function parseLaunches(provider:LiveProvider,body:string){
  const list:Announcement[]=[]
  const add=(title:string,date:number,anchor='')=>{
    title=title.replaceAll('&amp;','&').replaceAll('&apos;',"'").replaceAll('&#39;',"'").trim()
    if(!Number.isSafeInteger(date)||date<0||!title||title.length>160||/[<>\x00-\x1f]/.test(title))return
    if(!list.some(r=>r.title===title))list.push({title,date,anchor})
  }
  if(provider==='codex'){
    // Examine the item's metadata, never the release notes or their HTML.
    for(const match of body.matchAll(/<item>\s*<title>([^<]{1,220})<\/title>\s*<link>([^<]{1,300})<\/link>(?:(?!<\/item>)[\s\S]){0,1600}?<pubDate>([^<]{1,60})<\/pubDate>/gi)){
      const [,title,link,when]=match
      // The canonical RSS is hosted on Learn, but older item links still point
      // at the developer site. Keep only safe anchors, never a supplied host.
      const found=link.match(/^https:\/\/(?:developers\.openai\.com\/codex|learn\.chatgpt\.com\/docs)\/changelog\/?(#[a-z0-9_-]{1,149})$/)
      if(!found)continue
      if(!/^(?:(?:introducing|announcing|new)\s+)?(?:gpt[- ]\d|o\d)/i.test(title)||!/\bcodex\b/i.test(title))continue
      if(/retir|deprecat|sunset|remov|updates?|shut[ -]?down|API[- ]only|replac|discontinu|end of|no longer/i.test(title))continue
      add(title,Date.parse(when),found[1])
    }
  }else{
    for(const [,date,title] of body.matchAll(/^Model launch[ \t]*·[ \t]*([A-Za-z]+ \d{1,2}, \d{4})\s+### ([^\r\n]{1,160})\r?$/gm)){
      add(title,Date.parse(date+' 00:00:00 GMT'))
    }
  }
  return list.sort((a,b)=>b.date-a.date).slice(0,5)
}

const hour=3600000
export async function loadAnnouncements(db:Database,provider:LiveProvider,now:number){
  const codex=provider==='codex'
  const source=codex?official.codex+'/rss.xml':official.gemini+'.md'
  // A new upstream must not inherit the retry delay of a retired endpoint.
  const cacheKey=codex?'codex@'+new URL(source).hostname:provider
  const prior=await db.prepare('SELECT checked_at,retry_at,items FROM model_announcements WHERE provider=?')
    .bind(cacheKey).first<{checked_at:number;retry_at:number;items:string}>()
  const old={at:prior?.checked_at??0,items:prior?JSON.parse(prior.items):[]}
  if(prior&&prior.retry_at>now)return old
  // Concurrent opened tabs or repeated upstream errors must not cause a burst.
  const claim=await db.prepare('INSERT INTO model_announcements(provider,retry_at) VALUES(?,?) ON CONFLICT(provider) DO UPDATE SET retry_at=excluded.retry_at WHERE retry_at<=?')
    .bind(cacheKey,now+hour/4,now).run()
  if(!claim.meta.changes)return old
  try{
    const response=await fetch(source,{
      headers:{Accept:codex?'application/rss+xml,application/xml':'text/markdown,text/plain','User-Agent':'QuotaFlow/2.0'},
      redirect:'error',signal:AbortSignal.timeout(8500),
    })
    if(!response.ok){await response.body?.cancel();return old}
    const items=parseLaunches(provider,await bounded(response,codex?8388608:2097152))
    if(!items.length)return old
    await db.prepare('UPDATE model_announcements SET checked_at=?,retry_at=?,items=? WHERE provider=?')
      .bind(now,now+6*hour,JSON.stringify(items),cacheKey).run()
    return {at:now,items}
  }catch{return old}
}

export async function newsAPI(request:Request,db:Database,now=Date.now()){
  if(request.method!=='GET')return new Response(null,{status:405})
  if(request.headers.get('X-QuotaFlow')!=='1')return new Response(null,{status:403})
  const [codex,gemini]=await Promise.all([loadAnnouncements(db,'codex',now),loadAnnouncements(db,'gemini',now)])
  return Response.json(newsResponse.parse({codex,gemini}),{headers:{'Cache-Control':'private, no-store'}})
}
