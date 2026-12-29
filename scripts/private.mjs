import {readFile, mkdir, cp} from 'node:fs/promises'
import {build} from 'esbuild'
import {pack} from './release.mjs'

const manifest=JSON.parse(await readFile('.openai/hosting.json','utf8'))
if(!manifest.project_id || manifest.d1!=='DB' || manifest.static)throw new Error('A private Worker project and a D1 database are required')
const release=await pack()
const desktop=await build({entryPoints:['worker/desktop-client.ts'],write:false,bundle:true,platform:'browser',format:'iife',target:'es2020',minify:true})
await mkdir('dist/server',{recursive:true})
await cp('drizzle','dist/drizzle',{recursive:true})
await cp('.openai/hosting.json','dist/.openai/hosting.json')
await build({entryPoints:['worker/index.ts'],outfile:'dist/server/index.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,banner:{js:'const EMBEDDED='+JSON.stringify(release)+';const DESKTOP_JS='+JSON.stringify(desktop.outputFiles[0].text)+';'}})
console.log('Packaged private worker,',Object.keys(release.assets).length,'assets')
