import {ledgerAPI,type Database} from './api'

declare const ASSETS:Record<string,[string,string]>
export default {
  async fetch(request:Request,env:{DB:Database}){
    const url=new URL(request.url)
    if(url.pathname==='/api/ledger'){
      try{return await ledgerAPI(request,env.DB)}
      catch(e){
        const status=e instanceof SyntaxError?400:503
        return Response.json({error:status===400?'Malformed JSON':'Sync temporarily unavailable'},{status,headers:{'Cache-Control':'private, no-store'}})
      }
    }
    const key=url.pathname==='/'?'/index.html':url.pathname
    const asset=ASSETS[key]
    if(!asset||!['GET','HEAD'].includes(request.method))return new Response('Not found',{status:404})
    const [type,body]=asset
    return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(body),c=>c.charCodeAt(0)),{headers:{
      'Content-Type':type,'Cache-Control':key.startsWith('/assets/')?'private,max-age=31536000,immutable':'private,no-cache',
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self'"
    }})
  }
}
