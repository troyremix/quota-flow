import {execFileSync as exec} from 'node:child_process'
import {readFile,mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'

// Create the Pages commit from just the verified output, using a temporary
// index. Push without force, and never replace an unrelated branch.
const folder=resolve(process.argv[2]||'dist')
const git=(args,env={})=>exec('git',args,{encoding:'utf8',env:{...process.env,...env}}).trim()
const {revision}=JSON.parse(await readFile(resolve(folder,'version.json'),'utf8'))
if(git(['rev-parse','HEAD'])!==revision) throw Error('Expected matching source')
const dir=await mkdtemp(resolve(tmpdir(),'quota-flow-'))
const index={GIT_INDEX_FILE:resolve(dir,'index')}
const target='refs/heads/gh-pages'
const previous=git(['ls-remote','origin',target]).split(/\s+/)[0]
const parents=[]
if(previous){
  git(['fetch','--depth=1','origin',target])
  const marker=JSON.parse(git(['show',previous+':version.json']))
  if(marker.format!==1||!/^([a-f0-9]{40})$/.test(marker.revision))throw Error('Unexpected Pages branch, check manually.')
  parents.push('-p',previous)
}
git(['read-tree','--empty'],index)
const root=git(['rev-parse','--absolute-git-dir'])
const config={GIT_DIR:root,GIT_WORK_TREE:folder,...index}
exec('git',['add','-f','--','.'],{cwd:folder,env:{...process.env,...config}})
const tree=git(['write-tree'],config)
const commit=git(['commit-tree',tree,...parents,'-m','Publish QuotaFlow '+revision],{
  GIT_COMMITTER_NAME:'QuotaFlow',GIT_COMMITTER_EMAIL:'quotaflow@users.noreply.github.com',
  GIT_AUTHOR_NAME:'QuotaFlow',GIT_AUTHOR_EMAIL:'quotaflow@users.noreply.github.com'
})
if(git(['ls-remote','origin','refs/heads/main']).split(/\s+/)[0]!==revision)throw Error('A newer commit is available')
git(['push','origin',commit+':'+target])
console.log('Released '+revision+' to gh-pages at '+commit)
