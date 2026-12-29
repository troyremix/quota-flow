import assert from 'node:assert/strict'
import {readFile,stat} from 'node:fs/promises'
import path from 'node:path'

const html=await readFile('dist/index.html','utf8')
const manifest=JSON.parse(await readFile('dist/manifest.webmanifest','utf8'))
const sw=await readFile('dist/sw.js','utf8')
assert.equal(manifest.start_url,'./')
assert.equal(manifest.scope,'./')
assert.equal(manifest.display,'standalone')
assert.equal(manifest.id,'./')
assert.match(html,/viewport-fit=cover/)
assert.ok(!sw.includes('__BUILD__') && !sw.includes('__ASSETS__'))
const urls=[...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(m=>m[1])
for(const url of [...urls,...manifest.icons.map(i=>i.src)]){
  assert.ok(url.startsWith('./'),url+' must be relative to the repository')
  assert.ok((await stat(path.join('dist',url))).size>0)
  assert.ok(sw.includes(url.slice(2)))
}
for(const icon of [...manifest.icons,{src:'./icons/apple-touch-icon.png',sizes:'180x180'}]){
  const bytes=await readFile(path.join('dist',icon.src))
  const [w,h]=icon.sizes.split('x').map(Number)
  assert.equal(bytes.readUInt32BE(16),w)
  assert.equal(bytes.readUInt32BE(20),h)
}
assert.ok(!/https?:\/\/[^" ]+/.test(html),'No external requests on startup')
assert.ok(!(await stat('dist/.openai').catch(()=>null)),'Private deployment metadata must never ship to Pages')
console.log('Verified PWA manifest, icons, offline cache and repository-relative URLs')
