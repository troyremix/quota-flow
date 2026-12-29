import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'

const root=path.resolve('dist')
const names=await readdir(root,{recursive:true,withFileTypes:true})
const files=names.filter(x=>x.isFile() && x.name!=='sw.js' && !x.name.startsWith('.'))
  .map(x=>path.relative(root,path.join(x.parentPath,x.name)).split(path.sep).join('/')).sort()
const hash=createHash('sha256')
for(const f of files)hash.update(f).update(await readFile(path.join(root,f)))
const template=await readFile('scripts/service-worker.js','utf8')
const version=hash.update(template).digest('hex').slice(0,16)
await writeFile('dist/sw.js',template.replace('__BUILD__',version).replace('__ASSETS__',JSON.stringify(files)))
await writeFile('dist/.nojekyll','')
console.log('Offline assets:',files.length,'release:',version)
