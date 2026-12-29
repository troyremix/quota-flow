import { readdir,readFile,writeFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const types={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'}
export async function pack(dir='dist'){
  const assets={}
  for(const name of (await readdir(dir,{recursive:true})).sort()){
    const type=types[extname(name)]
    if(!type || !/^(index\.html|assets[\\/]|icons[\\/]|sw\.js|manifest\.webmanifest)/.test(name)) continue
    assets['/'+name.replaceAll('\\','/')]=[type,(await readFile(resolve(dir,name))).toString('base64')]
  }
  for(const name of ['/index.html','/sw.js','/manifest.webmanifest'])if(!assets[name])throw Error('Missing '+name)
  const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
  return {format:1,accountSync:1,revision,assets}
}

if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const dir=process.argv[2]||'dist'
  const release=await pack(dir)
  const compressed=gzipSync(JSON.stringify(release),{level:9})
  if(compressed.length>1_500_000) throw new Error('Release exceeds the gateway limit')
  await writeFile(resolve(dir,'quotaflow-release.bin'),compressed)
  await writeFile(resolve(dir,'version.json'),JSON.stringify({format:1,revision:release.revision})+'\n')
  await writeFile(resolve(dir,'.nojekyll'),'')
  console.log('Prepared static bundle from '+release.revision+' ('+compressed.length+' bytes).')
}
