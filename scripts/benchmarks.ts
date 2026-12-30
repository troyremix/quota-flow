// Run on demand to refresh the offline seed. Write only if all sources parse.
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {categories,boardsSchema,mergeBoards,type Board} from '../src/core/benchmarks'
import {parseScores,readBoard} from '../worker/scoreSource'

const target='src/core/scoreSnapshot.json'
const directory=process.argv[2]
const saved=boardsSchema.parse(JSON.parse(await readFile(target,'utf8')))
const fresh:Board[]=[]
for(const category of categories){
  const board=directory?parseScores(await readFile(join(directory,category+'.html'),'utf8'),category):await readBoard(category)
  console.log(category,board.date,board.rows.length,'matching results of',board.total)
  fresh.push(board)
}
const all=mergeBoards(saved,fresh)
if(!fresh.every(b=>all.includes(b)))throw Error('Older or future-dated source')
const lines=all.map(({rows,...board})=>JSON.stringify(board).slice(0,-1)+',"rows":[\n    '+
  rows.map(row=>JSON.stringify(row)).join(',\n    ')+'\n  ]}')
await writeFile(target,'[\n  '+lines.join(',\n  ')+'\n]\n')
