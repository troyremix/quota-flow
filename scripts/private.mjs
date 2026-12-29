import {readFile, mkdir, cp} from 'node:fs/promises'
import {build} from 'esbuild'
import {pack} from './release.mjs'

const manifest=JSON.parse(await readFile('.openai/hosting.json','utf8'))
if(!manifest.project_id || manifest.d1!=='DB' || manifest.static)throw new Error('A private Worker project and a D1 database are required')
const release=await pack()
await mkdir('dist/server',{recursive:true})
await cp('drizzle','dist/drizzle',{recursive:true})
await cp('.openai/hosting.json','dist/.openai/hosting.json')
await build({entryPoints:['worker/index.ts'],outfile:'dist/server/index.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,banner:{js:'const EMBEDDED='+JSON.stringify(release)+';'}})
console.log('Packaged private worker,',Object.keys(release.assets).length,'assets')
