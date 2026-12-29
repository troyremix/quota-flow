export type Release={format:1;accountSync:1;revision:string;assets:Record<string,[string,string]>}

// Only public, pre-tested frontend files are fetched. The private database and
// all authentication are handled locally by the Worker on the same origin.
const sources=[
  'https://troyremix.github.io/quota-flow/quotaflow-release.bin',
  'https://raw.githubusercontent.com/troyremix/quota-flow/gh-pages/quotaflow-release.bin'
]
const revision=/^[0-9a-f]{40}$/
const validPath=/^\/(?:index\.html|sw\.js|manifest\.webmanifest|(?:icons|assets)\/[A-Za-z0-9._-]+\.(?:css|js|webp|woff2|png|svg))$/
export function validRelease(value:unknown):value is Release{
  if(!value || typeof value!=='object')return false
  const r=value as Release
  if(r.format!==1 || r.accountSync!==1 || typeof r.revision!=='string'||!revision.test(r.revision)||!r.assets||typeof r.assets!=='object')return false
  if(!r.assets['/index.html']||!r.assets['/sw.js']||!r.assets['/manifest.webmanifest'])return false
  const files=Object.entries(r.assets)
  return files.length<120 && files.every(([key,v])=>validPath.test(key)&&Array.isArray(v)&&v.length===2&&typeof v[0]==='string'&&
    /^(text\/(?:javascript|css|html)|image\/(?:png|webp|svg\+xml)|font\/woff2|application\/manifest\+json)(;charset=utf-8)?$/.test(v[0])&&
    typeof v[1]==='string'&&v[1].length>0&&v[1].length%4===0&&!/[^A-Za-z0-9=+/]/.test(v[1]))
}

async function load(source:string):Promise<Release>{
  const res=await fetch(source,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(2200)})
  if(!res.ok||!res.body)throw Error('release-unavailable-'+res.status)
  if(+(res.headers.get('content-length')||0)>1_500_000)throw Error('too-large')
  const read=res.body.pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder=new TextDecoder()
  let body=''
  while(true){
    const {value,done}=await read.read()
    if(done)break
    body+=decoder.decode(value,{stream:true})
    if(body.length>5_000_000){await read.cancel();throw Error('too-large')}
  }
  const release:unknown=JSON.parse(body+decoder.decode())
  if(!validRelease(release))throw Error('invalid-release')
  return release
}

async function latest(){
  // Pages can cache a branch URL for ten minutes. A common two-minute key
  // keeps edge caching effective without sending any device or user details.
  const channel='?window='+Math.floor(Date.now()/120000)
  try{return await load(sources[0]+channel)}
  catch{return load(sources[1]+channel)}
}

let cached:Release|undefined
let nextCheck=0
let pending:Promise<void>|undefined
let lastStatus='initial'
export async function frontend(fallback:Release,now=Date.now()){
  if(now>=nextCheck){
    if(!pending)pending=latest().then(pkg=>{
      cached=pkg
      lastStatus='current'
    }).catch((e:unknown)=>{
      lastStatus=e instanceof Error && /^(release-unavailable-\d+|invalid-release|too-large)$/.test(e.message)?e.message:'unavailable'
    }).finally(()=>{
      const time=Date.now()
      nextCheck=lastStatus==='current'?(Math.floor(time/120000)+1)*120000:time+30000
      pending=undefined
    })
    await pending
  }
  return {release:cached??fallback,source:cached?'github':'embedded',status:lastStatus}
}
