import {readFile, readdir, mkdir, cp} from 'node:fs/promises'
import {build} from 'esbuild'
import {resolve,extname} from 'node:path'

const manifest=JSON.parse(await readFile('.openai/hosting.json','utf8'))
if(!manifest.project_id || manifest.d1!=='DB' || manifest.static)throw new Error('A private Worker project and a D1 database are required')
const types={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'}
const assets={}
for(const name of await readdir('dist',{recursive:true})){
  if(!types[extname(name)])continue
  assets['/'+name.replaceAll('\\','/')]=[types[extname(name)],(await readFile(resolve('dist',name))).toString('base64')]
}
await mkdir('dist/server',{recursive:true})
await cp('drizzle','dist/drizzle',{recursive:true})
await cp('.openai/hosting.json','dist/.openai/hosting.json')
await build({entryPoints:['worker/index.ts'],outfile:'dist/server/index.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,banner:{js:'const ASSETS='+JSON.stringify(assets)+';'}})
console.log('Packaged private worker,',Object.keys(assets).length,'assets')
