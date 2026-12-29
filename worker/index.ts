import {ledgerAPI} from './api'
import {githubAPI} from './github'
import {canInstall,githubRegistration,visitor,type GitEnv} from './github-app'
import {desktopResponse} from './desktop'
import {liveAPI} from './live'
import {frontend,type Release} from './release'

declare const EMBEDDED:Release
export default {
  async fetch(request:Request,env:GitEnv){
    const url=new URL(request.url)
    if(url.pathname==='/api/github'||url.pathname==='/api/github/public'||['/github/connect','/github/manifest','/github/installed'].includes(url.pathname)){
      try{
        return url.pathname.startsWith('/github/')?await githubRegistration(request,env):await githubAPI(request,env)
      }catch(e){
        return Response.json({error:'GitHub temporarily unavailable'},{status:e instanceof SyntaxError?400:503,headers:{'Cache-Control':'private, no-store'}})
      }
    }
    if(url.pathname==='/api/ledger'||url.pathname==='/api/live'){
      try{
        if(url.pathname==='/api/ledger')return await ledgerAPI(request,env.DB)
        const res=await liveAPI(request,env.DB)
        // A short-lived deployment check can confirm the gateway binding on
        // a genuine signed-in report. Never log an identifier or the report.
        if(res.ok&&request.method==='POST'&&Number(env.QF_GH_CHECK_UNTIL)>Date.now()){
          const match=await visitor(request,env).catch(()=>null)
          console.info(match&&canInstall(env)?'QuotaFlow project access verified':'QuotaFlow project access unverified')
        }
        return res
      }
      catch(e){
        const status=e instanceof SyntaxError?400:503
        return Response.json({error:status===400?'Malformed JSON':'Sync temporarily unavailable'},{status,headers:{'Cache-Control':'private, no-store'}})
      }
    }
    if(!['GET','HEAD'].includes(request.method))return new Response('Not found',{status:404})
    if(url.pathname==='/desktop'||url.pathname==='/desktop.js')return desktopResponse(url.pathname,request.method==='HEAD')
    // Content-hashed files can be served without contacting the publication
    // service, including when the device has just come back online.
    const known=url.pathname.startsWith('/assets/') && EMBEDDED.assets[url.pathname]
    const {release,source,status}=known?{release:EMBEDDED,source:'embedded',status:'current'}:await frontend(EMBEDDED)
    if(url.pathname==='/build-info.json')return Response.json({source,status,revision:release.revision},{headers:{'Cache-Control':'private, no-store'}})
    const key=url.pathname==='/'?'/index.html':url.pathname
    const asset=release.assets[key]||EMBEDDED.assets[key]
    if(!asset)return new Response('Not found',{status:404})
    const [type,body]=asset
    const bytes=Uint8Array.from(atob(body),c=>c.charCodeAt(0))
    const output=key==='/index.html'?new TextDecoder().decode(bytes).replace('<head>','<head><meta name="quotaflow-sync" content="account">'):bytes
    return new Response(request.method==='HEAD'?null:output,{headers:{
      'Content-Type':type,'Cache-Control':key.startsWith('/assets/')?'private,max-age=31536000,immutable':'private,no-cache',
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self'"
    }})
  }
}
