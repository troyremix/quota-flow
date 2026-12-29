/* Build-time substitutions intentionally restrict cache writes to this app. */
const ROOT=new URL(self.registration.scope)
const PREFIX='quotaflow:'+ROOT.pathname+':'
const CACHE=PREFIX+'d2f1aa39e0616e7d'
const SHELL=["assets/index-DYZETBvy.js","assets/index-XfcfyM2U.css","assets/inter-latin-wght-normal-B-_oQOMI.woff2","assets/react-Cb4AM5Ez.js","assets/schema-CuC_3cpb.js","assets/sky-BUrWFE8f.webp","assets/time-BDx6lZXm.js","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/maskable-512.png","icons/quota.svg","index.html","manifest.webmanifest"].map(file=>new URL(file,ROOT).href)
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
