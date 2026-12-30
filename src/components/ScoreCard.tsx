import {
  ArrowUpRight,AudioLines,Braces,Calculator,FileStack,FileText,Image as Picture,
  Languages,MessageSquare,SquareTerminal,Type,Video,type LucideIcon,
} from 'lucide-react'
import {boardURL,scoresFor,subjects,terminalTitle,type Category,type Rating,type Score} from '../core/benchmarks'
import {inputLabels,specsChecked,type InputKind,type ModelSpec} from '../core/modelSpecs'
import {identity,lookupSpec} from '../core/publicModels'
import {levelName,type LibraryModel} from '../core/modelLibrary'
import {useBenchmarks} from '../core/useBenchmarks'

const modes:Record<InputKind,LucideIcon>={text:Type,image:Picture,audio:AudioLines,video:Video,pdf:FileText,docs:FileStack}
const domains:Record<Category,LucideIcon>={
  text:MessageSquare,coding:Braces,math:Calculator,chinese:Languages,vision:Picture,document:FileText,terminal:SquareTerminal,
}
const external={target:'_blank',rel:'noopener noreferrer'}
const stamp=(date:string)=>date.replaceAll('-','.')
const digits=(n:number)=>Math.round(n).toLocaleString('en-US')
const effort=(row:Rating)=>row.level?levelName(row.level):'档位未标明'
const value=(category:Category,row:Rating)=>category==='terminal'?row.score.toFixed(1)+'%':digits(row.score)
function Rank({item}:{item:Score}){
  return <span className="score-rank" aria-label={'第 '+item.main.rank+' 名，共 '+item.total+' 项'}>
    <b>#{item.main.rank}</b><span> / {item.total}</span>
  </span>
}

function Capabilities({spec}:{spec:ModelSpec}){
  const directory=spec.via==='openrouter'
  return <section className="model-inputs" aria-label="模型能力">
    <div className="score-cap"><h3>{spec.inputs.length>1?'多模态输入':'输入能力'}</h3>
      <a href={spec.source} {...external}>{directory?'OpenRouter':'官方规格'}<ArrowUpRight size={14}/></a>
    </div>
    <ul className="input-modes">
      {spec.inputs.map(kind=>{
        const Icon=modes[kind]
        return <li key={kind} title={kind==='docs'?spec.documents:undefined}><Icon aria-hidden size={17}/>{inputLabels[kind]}</li>
      })}
    </ul>
    {spec.tools.length>0&&<div className="model-tools"><span>借助工具</span>
      <ul>{spec.tools.slice(0,4).map(tool=><li key={tool}>{tool}</li>)}</ul>
    </div>}
    <p className="spec-caveat">{directory?'来自 OpenRouter 的输入规格，待厂商文档核对。':'以上为 API 能力，客户端支持可能不同。'}
      {spec.checked&&<time dateTime={spec.checked}> {stamp(spec.checked)}</time>}
    </p>
  </section>
}

function Hero({item,sky}:{item:Score;sky:string}){
  const row=item.main
  return <a className="score-hero" href={boardURL(item.category)} {...external}>
    <img alt="" src={sky}/>
    <span className="score-brand">Arena · 文本对话<ArrowUpRight size={15}/></span>
    <span className="score-pair"><strong>{digits(row.score)}<small> 分</small></strong><Rank item={item}/></span>
    <span className="score-byline">{effort(row)} · {digits(row.samples)} 票 · {stamp(item.date)}</span>
  </a>
}

function ResultLine({item,meta}:{item:Score;meta?:string}){
  const Icon=domains[item.category]
  return <a className={'score-row topic-'+item.category} href={boardURL(item.category)} {...external}>
    <span className="score-subject"><Icon size={17} aria-hidden/><span>{subjects[item.category]}{meta&&<small>{meta}</small>}</span></span>
    <strong>{value(item.category,item.main)}</strong>
    <Rank item={item}/>
    <ArrowUpRight aria-hidden size={14}/>
  </a>
}

function Method({results,spec}:{results:Score[];spec?:ModelSpec}){
  return <details className="score-method">
    <summary>评分说明与测试样本</summary>
    <p>Arena 按用户盲选偏好评分，各分榜独立排名。分数取整，名次沿用榜单，区间为原榜公布的排名范围。没有对应成绩的分项不显示。</p>
    {results.some(b=>b.category==='terminal')&&<p>{terminalTitle} 统计智能体完成终端任务的比例。按模型、客户端与推理档位的组合排名，误差为 95% 置信区间。</p>}
    <p>优先显示所选档位，其次显示该榜收录的最高推理档位。以下均为公开测试，与个人额度无关。</p>
    {results.map(item=><section key={item.category}>
      <a href={boardURL(item.category)} {...external}>{item.category==='terminal'?terminalTitle:'Arena · '+subjects[item.category]}<ArrowUpRight size={13}/></a>
      <span>{stamp(item.date)}</span>
      {item.rows.map(row=><p key={row.level}>
        {effort(row)} · {value(item.category,row)}{row.margin!==undefined?' ± '+row.margin+'%':''} · #{row.rank} / {item.total}
        {row.range?' · 区间 '+row.range.join('–'):''} · {digits(row.samples)} {item.category==='terminal'?'次':'票'}
      </p>)}
    </section>)}
    {spec&&spec.tools.length>4&&<p>其他工具包括{spec.tools.slice(4).join('、')}。</p>}
    {spec&&<p>{spec.documents?'文档包括 '+spec.documents+'。':''}规格来源 · {spec.via==='openrouter'?'OpenRouter':spec.organization} · {stamp(spec.checked??specsChecked)}</p>}
  </details>
}

function PublishedScores({id,client,sky,selected}:{id:string;client:string;sky:string;selected:string}){
  const {boards,profiles}=useBenchmarks()
  const spec=lookupSpec(id,profiles)
  const results=scoresFor(boards,id,selected)
  if(!spec&&!results.length)return <p className="score-note" role="status">待收录 · 暂未匹配到该版本的公开资料，后续同步时自动查找。</p>
  const hero=results.find(b=>b.category==='text')
  const arena=results.filter(b=>b.category!=='terminal'&&b.category!=='text')
  const terminal=results.find(b=>b.category==='terminal')
  const reference=hero??arena[0]
  const varying=arena.some(b=>b.date!==reference.date||b.main.level!==reference.main.level)
  const mismatch=selected&&results.some(b=>b.main.level!==selected)
  return <div className="model-scores">
    {hero&&<Hero item={hero} sky={sky}/>}
    {mismatch&&<p className="score-note">你选择了 {levelName(selected)}。部分榜单仅有其他档位的成绩，已标明测试档位。</p>}
    {spec?<Capabilities spec={spec}/>:<p className="score-note">输入能力待收录，已找到该版本的公开成绩。</p>}
    {arena.length>0&&<section aria-label="Arena 分项评分">
      <div className="score-cap"><h3>Arena 分项</h3>
        <span>{varying?'':effort(reference.main)+' · '+(!hero?stamp(reference.date)+' · ':'')}评分与排名</span>
      </div>
      {arena.map(item=><ResultLine key={item.category} item={item} meta={varying?effort(item.main)+' · '+stamp(item.date):undefined}/>)}
    </section>}
    {terminal&&<section className="terminal-score" aria-label={terminalTitle}>
      <div className="score-cap"><h3>{terminalTitle}</h3><span>{stamp(terminal.date)}</span></div>
      <ResultLine item={terminal} meta={client+' · '+effort(terminal.main)}/>
    </section>}
    {results.length?<Method results={results} spec={spec}/>:<p className="score-note">跑分待收录 · 暂无对应版本的公开榜单成绩。</p>}
  </div>
}

export function ScoreCard({model,sky,variant}:{model:LibraryModel;sky:string;variant?:string}){
  const match=identity(model.key)
  if(!match)return <p className="score-note">{/^orchestrator([-_.]|$)/i.test(model.key)?
    '这是多模型协作模式，暂无独立跑分。':'暂未匹配到该版本的公开评测和官方规格。'}</p>
  const selected=model.variants.find(row=>row.id===variant)?.level??''
  return <PublishedScores id={match.id} client={match.client} sky={sky} selected={selected}/>
}
