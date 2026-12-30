/* Build-time substitutions intentionally restrict cache writes to this app. */
const ROOT=new URL(self.registration.scope)
const PREFIX='quotaflow:'+ROOT.pathname+':'
const CACHE=PREFIX+'6a9ed54df80fef40'
const SHELL=["assets/antigravity-color-DgAQAdn3.svg","assets/astra-rM7hD4p_.webp","assets/astra-sky-DZ3rl2oC.webp","assets/carbon-CDxpzz2Y.webp","assets/carbon-sky-kScUsLcB.webp","assets/index-Bh-cjgPC.css","assets/index-Du7n_B0D.js","assets/inter-latin-wght-normal-B-_oQOMI.woff2","assets/luna-AIx8Efl-.webp","assets/luna-sky-u2lqeR2D.webp","assets/neon-BChapcw2.webp","assets/neon-sky-DbqUG1AW.webp","assets/react-Cb4AM5Ez.js","assets/schema-CggwnIz1.js","assets/sol-DWkFdbxg.webp","assets/sol-sky-DYmxlZzH.webp","assets/terra-l1NZFDj6.webp","assets/terra-sky-DYiwuc0s.webp","assets/time-BDx6lZXm.js","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/maskable-512.png","icons/quota.svg","index.html","manifest.webmanifest"].map(file=>new URL(file,ROOT).href)
const INDEX=new URL('index.html',ROOT).href

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE)
    await Promise.all(SHELL.map(async url=>{
      const res=await fetch(url,{cache:'reload',credentials:'same-origin',redirect:'error'})
      if(!res.ok || res.type==='opaque') throw new Error('Incomplete offline assets')
      const type=res.headers.get('Content-Type')||''
      if(!url.endsWith('.html') && type.startsWith('text/html'))throw new Error('Unexpected HTML')
      await cache.put(url,res)
    }))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const names=await caches.keys()
    await Promise.all(names.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET')return
  const url=new URL(request.url)
  if(url.origin!==ROOT.origin || !url.pathname.startsWith(ROOT.pathname))return
  url.hash=''
  url.search=''
  const doc=request.mode==='navigate' && (url.href===ROOT.href || url.href===INDEX)
  if(!doc&&!SHELL.includes(url.href))return
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE)
    if(doc){
      try{
        // Check for the newest entry point, never overwrite the coherent offline
        // release with a document referencing assets from a different build.
        const res=await fetch(request,{cache:'no-cache',signal:AbortSignal.timeout(5000)})
        if(res.ok || res.status===401 || res.status===403) return res
      }catch{/* use cached shell when offline */}
    }
    return (await cache.match(doc?INDEX:url.href)) || fetch(request)
  })())
})

self.addEventListener('push',event=>{
  let data
  try{data=event.data?.json()}catch{}
  const body=typeof data?.body==='string'?data.body.slice(0,520):'有新的额度动态。'
  event.waitUntil(self.registration.showNotification('QuotaFlow',{
    body,tag:typeof data?.tag==='string'?data.tag.slice(0,80):'quotaflow',
    icon:new URL('icons/apple-touch-icon.png',ROOT).href,
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const current=windows.find(c=>{
      const page=new URL(c.url)
      return page.origin===ROOT.origin&&(page.pathname===ROOT.pathname||page.pathname===new URL(INDEX).pathname)
    })
    if(current){
      await current.focus()
      current.postMessage({type:'open-notifications'})
    }else await self.clients.openWindow(new URL('#home/notifications',ROOT).href)
  })())
})
