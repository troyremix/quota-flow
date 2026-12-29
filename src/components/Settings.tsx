import {useState,type ReactNode} from 'react'
import {Archive, Bell, CalendarPlus, Check, ChevronRight, CircleHelp, ClipboardPaste, Clock3, CloudCheck, CreditCard, Database, Download, FileJson, FolderKanban, GitBranch, Globe, Home, MessageSquareText, Monitor, Plus, RefreshCw, RotateCcw, Settings2, Share, Smartphone, Sparkles, SquareStack, Upload, UserRound, type LucideIcon} from 'lucide-react'
import {useApp,type Modal} from '../context'
import {countdown,dateStamp,shortDate,startOfDay} from '../core/quota'
import {backupFile,download,privateSync,readBackup} from '../core/storage'
import {resetCalendar,type ResetEvent} from '../core/calendar'
import {sampleData} from '../core/demo'
import {displayPercent,digit,livePercent,type Ledger} from '../core/schema'
import {providerName,groupName,slotKey,windowName} from '../core/live'
import {Confirm,Empty,ErrorLine,Logo,Sheet} from './kit'

function Line({icon:Icon,title,detail,click,selected,danger}:{icon:LucideIcon;title:string;detail?:string;click:()=>void;selected?:boolean;danger?:boolean}){
  return <button className={'setting-line'+(danger?' danger':'')} onClick={click}>
    <span className="setting-icon"><Icon size={20}/></span><span><strong>{title}</strong>{detail&&<small>{detail}</small>}</span>{selected?<Check size={19} className="selected"/>:<ChevronRight size={18}/>}
  </button>
}

function Backups(){
  const {base:data,space,save,links}=useApp()
  const [file,set]=useState<Ledger>()
  const [error,fail]=useState('')
  const [restore,confirm]=useState(false)
  const [reset,ask]=useState(false)
  const share=async()=>{
    const file=backupFile(data)
    try{
      if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:'QuotaFlow 备份'})
      else download(file)
    }catch(e){if((e as Error).name!=='AbortError')fail('无法分享，请尝试直接导出。')}
  }
  if(file&&restore)return <Confirm title="恢复备份？" yes="确认恢复" cancel={()=>confirm(false)}
    onConfirm={()=>save(file,'已恢复备份')}>
    <p>将用备份中的 {file.subs.length} 个订阅、{file.projects.length} 个项目和 {file.sessions.length} 次会话替换当前{space==='demo'?'示例':'个人'}空间的全部数据。</p>
    <button className="text-btn" onClick={()=>download(backupFile(data))}>先下载当前数据</button>
  </Confirm>
  if(reset)return <Confirm title="重建示例数据？" yes="重建示例" cancel={()=>ask(false)} onConfirm={()=>save(sampleData(Date.now()),'已重建示例')}>
    仅重建示例空间中的数据。你的个人空间会保留。
  </Confirm>
  return <Sheet title="备份与迁移" back>
    <div className="form-grid">
      <div className="note-box"><h3>{space==='demo'?'示例空间':'我的空间'}</h3>
        <p>{data.subs.length} 个订阅 · {data.projects.length} 个项目 · {data.sessions.length} 次会话</p></div>
      <div className="setting-list">
        <Line icon={Download} title="导出 JSON 备份" detail="包含本空间的订阅、项目、会话与重置记录" click={()=>download(backupFile(data))}/>
        <Line icon={Share} title="分享备份" detail="可使用隔空投送转移到其他设备" click={share}/>
        <label className="setting-line file-btn"><span className="setting-icon"><Upload size={20}/></span><span><strong>从文件恢复</strong><small>选择 QuotaFlow 备份，核对后再替换</small></span><ChevronRight size={18}/>
          <input type="file" aria-label="从文件恢复" accept=".json,application/json" onChange={async e=>{
            const input=e.target.files?.[0];e.target.value=''
            if(!input)return
            try{const ledger=await readBackup(input);set(ledger);confirm(true);fail('')}catch(e){fail((e as Error).message)}
          }}/>
        </label>
        {space==='demo'&&<Line icon={RotateCcw} title="重建示例数据" click={()=>ask(true)}/>}
      </div>
      <ErrorLine text={error}/>
      {links.size>0&&<p className="hint">备份含自填的套餐与价格。自动读数和配对独立保存，恢复备份不会修改电脑连接。</p>}
      <p className="hint">备份是可阅读的 JSON 文件，可能含有私人笔记。请妥善保存，只分享给受信任的设备。</p>
    </div>
  </Sheet>
}

function Sync(){
  const {status,sync,lastSync,space,open}=useApp()
  const [confirm,set]=useState<'local'|'remote'>()
  if(confirm)return <Confirm title="解决同步冲突" cancel={()=>set(undefined)} yes="确认使用" onConfirm={()=>{sync(confirm);set(undefined)}}>
    {confirm==='local'?'本机的记录将替换云端版本。':'云端记录将替换本机个人空间的记录。'}请先备份需要保留的数据。
  </Confirm>
  return <Sheet title="数据与同步" back>
    <div className="form-grid">
      <div className="note-box">
        <h3>{!privateSync?'仅保存在此设备':({large:'超出同步容量 · 已保存在本机',synced:'已同步',syncing:'正在同步',offline:'离线 · 已保存在本机',conflict:'其他设备也有修改',local:'仅本机'})[status]}</h3>
        {status==='large'&&<p>个人空间文件过大。请先导出完整备份，再精简会话笔记或历史记录。单次同步最多 8 MB，压缩存储也有容量限制。</p>}
        {lastSync>0&&<p>上次保存至云端 · {dateStamp(lastSync)}</p>}
      </div>
      <div className="prose">{privateSync?<><p>个人空间通过当前登录账号同步。打开应用或切换回前台时会检查更新，网络中断时可继续记录。</p><p>不同设备同时编辑时，可以先导出本机备份，再选择要保留的版本。</p></>:
        <><p>此版本把数据存入当前浏览器或主屏应用的本地数据库。不同设备不会自动共享。清除站点数据或移除主屏应用可能导致记录丢失。</p>
          <p>添加到主屏幕后即可独立启动。若要更换设备，请在原设备导出备份，传至新设备后在同一空间恢复。</p></>}
        {space==='demo'&&<p>示例空间始终只保存在本机。</p>}</div>
      <button className="btn secondary" onClick={()=>open({type:'backup'})}><Archive size={17}/>备份与迁移</button>
      {privateSync&&(status==='conflict'?<><button className="btn primary" onClick={()=>set('local')}>保留本机版本</button><button className="btn secondary" onClick={()=>set('remote')}>使用云端版本</button></>:<button disabled={status==='syncing'} className="btn primary" onClick={()=>sync()}>检查同步</button>)}
    </div>
  </Sheet>
}

function calendarFile(events:ResetEvent[]){
  const content=resetCalendar(events,Date.now())
  download(new File([content],'QuotaFlow-reset.ics',{type:'text/calendar'}))
}

function Resets({alerts}:{alerts:boolean}){
  const {stats,open,now,data,links,live,space}=useApp()
  const windows=alerts?stats.warning:stats.planned.filter(w=>w.next!==null)
  const since=startOfDay(now)
  const today=data.changes.filter(c=>!links.has(c.subId)&&c.count>0&&c.at>=since)
  return <Sheet title={alerts?'额度提醒':'重置日程'} subtitle={alerts?'显示 2 小时内重置或剩余不超过 15% 的额度。':'按下次重置时间排列，均为本机时间。'}>
    <div className="form-grid">
      {windows.length?<div className="setting-list">
        {windows.map(w=><div key={w.id} className="reset-line">
          <button className="setting-line" onClick={()=>open({type:'detail',id:w.sub.id})}>
            <Logo provider={w.sub.provider} size={39}/>
            <span><strong>{w.sub.name} · {w.name}</strong><small>剩余 {w.remaining===null?digit(w.amount!)+' 次':links.has(w.sub.id)?livePercent(w.remaining):displayPercent(w.remaining)}{w.next!==null?' · '+shortDate(w.next,now)+' 重置':''}</small></span>
            <b className={w.remaining!==null&&w.remaining<=15?'red':''}>{w.next?countdown(w.next,now,true):links.has(w.sub.id)?'未知':'手动'}</b>
          </button>
          {!alerts&&w.next&&<button className="icon-btn" title="添加到日历" aria-label={'导出 '+w.sub.name+' 重置日历'} onClick={()=>calendarFile([{name:w.sub.name+' '+w.name,at:w.next!,id:w.id}])}><CalendarPlus size={19}/></button>}
        </div>)}
      </div>:<Empty compact title={alerts?'暂无符合条件的额度':'没有安排重置时间'} icon={alerts?Bell:Clock3}/>}
      {!alerts&&windows.length>1&&<button className="btn secondary" onClick={()=>calendarFile(windows.map(w=>({
        name:w.sub.name+' '+w.name,at:w.next!,id:w.id
      })))}><CalendarPlus size={17}/>导出全部日历提醒</button>}
      {!alerts&&windows.length>0&&<p className="hint">每项导出下一次重置。导入系统日历后提前 30 分钟提醒，时间不足时改为提前 5 分钟、1 分钟或到点提醒。</p>}
      {alerts&&privateSync&&space==='personal'&&<div className="setting-list">
        <Line icon={Bell} title="系统通知" detail="重置、额度与新增模型" click={()=>open({type:'push'})}/>
        {stats.linked.map(l=><Line key={l.provider} icon={SquareStack} title={(l.provider==='codex'?'Codex':'Antigravity')+' 可选模型'} click={()=>open({type:'models',provider:l.provider})}/>)}
        <Line icon={Globe} title="官方模型动态" click={()=>open({type:'news'})}/>
      </div>}
      {alerts&&<button className="btn secondary" onClick={()=>open({type:'stats'})}>查看全部重置时间</button>}
      {!alerts&&stats.today>0&&<div><h3>今天已重置 · {stats.today} 次</h3>
        <div className="change-log">{stats.todayEvents.map(e=>{
          const w=live.feed?.[e.provider]?.windows.find(s=>slotKey(s)===slotKey(e))
          return <div key={e.provider+slotKey(e)+e.at}><span>{providerName(e.provider)} · {groupName(e.group)} {w?windowName(w):''}</span><small>{dateStamp(e.at).slice(-5)}</small></div>
        })}{today.map(c=><div key={c.id}><span>{data.subs.find(s=>s.id===c.subId)?.name} · {c.quotaName}</span>
          <small>{dateStamp(c.at).slice(-5)}{c.count>1?' 等':''}</small></div>)}</div></div>}
    </div>
  </Sheet>
}

function Guide({title,children}:{title:string;children:ReactNode}){
  return <Sheet title={title} back><div className="prose">{children}</div></Sheet>
}

export function Auxiliary({type}:{type:Modal['type']}){
  const {data,myData,space,open,select,stats,status,live}=useApp()
  switch(type){
    case 'install':return <Guide title="添加到主屏幕">
      <h3><Smartphone size={20}/>iPhone 和 iPad</h3>
      <p>用 Safari 打开此页面，轻点分享按钮，选择「添加到主屏幕」。如果看到「作为网页 App 打开」，请打开这个开关，然后点「添加」。</p>
      <p>看不到该操作时，请向下滑到「编辑操作」中查找。若从其他 App 打开，请先选择「在 Safari 打开」。</p>
      <h3><Home size={20}/>电脑</h3>
      <p>使用 Chrome 或 Edge 打开网页，选择地址栏或浏览器菜单中的「安装 QuotaFlow」。macOS Safari 可选择「文件 → 添加到程序坞」。</p>
      <p>安装后请保持联网完整打开一次，便于缓存离线所需文件。不同浏览器和主屏应用的本机数据可能独立，迁移前请先导出备份。</p>
    </Guide>
    case 'usageHelp':return <Guide title="额度的数据来源">
      <h3>自动同步</h3><p>Windows 助手通过官方工具查询 Codex 和 Google AI（Antigravity）的实际额度，每个模型组单独显示。</p>
      <button className="text-btn" onClick={()=>open({type:'live'})}>查看连接方式<ChevronRight size={16}/></button>
      <h3>校准用量</h3><p>打开服务商的用量页或在 CLI 中查看额度。使用「更新额度」直接填写已用或剩余，也可以粘贴含有百分比的状态文本。</p>
      <h3>本机导入</h3><p>支持 Codex 会话 JSONL 中最近一条有效的 rate_limits、Claude Code 状态栏的五小时和七天额度 JSON，以及含有「已用」或「剩余」的用量文本。</p>
      <p>只提取额度字段，保存前请核对平台、比例与重置时间。应用不会读取服务商账号、扫描设备或上传原始日志。</p>
      <h3>周期和会话</h3><p>固定周期按你设置的时间恢复，包含多次错过的重置。若下次窗口取决于何时开始使用，请选择「仅重置一次」。补录更早的会话只会留下历史，不会重复影响已校准的用量。</p>
    </Guide>
    case 'new':return <Sheet title="快速添加"><div className="setting-list">
      {stats.plans.length>0&&<><Line icon={MessageSquareText} title="记录会话" click={()=>open({type:'session'})}/>
        {stats.manual.some(v=>!v.sub.paused)&&<Line icon={RefreshCw} title="更新额度" click={()=>open({type:'editUsage'})}/>}</>}
      {privateSync&&<Line icon={Monitor} title="自动同步" click={()=>open({type:'live'})}/>}
      <Line icon={CreditCard} title="添加订阅" click={()=>open({type:'subscription'})}/>
      <Line icon={FolderKanban} title="新建项目" click={()=>open({type:'project'})}/>
    </div></Sheet>
    case 'workspaces':return <Sheet title="切换空间"><div className="form-grid">
      <div className="setting-list">
        <Line icon={UserRound} title="我的空间" detail={privateSync?'仅当前账号可见，跨设备同步':'本机的个人记录'} selected={space==='personal'} click={()=>select('personal')}/>
        <Line icon={Sparkles} title="示例空间" detail="独立的演示数据，可试用所有操作" selected={space==='demo'} click={()=>select('demo')}/>
        <Line icon={Settings2} title="设置与备份" click={()=>open({type:'settings'})}/>
      </div>
      {space==='demo'&&<button className="btn primary block" onClick={()=>open({type:'subscription'})}><Plus size={18}/>{myData.subs.length?'添加到我的空间':'添加我的第一个订阅'}</button>}
    </div></Sheet>
    case 'notifications':return <Resets alerts/>
    case 'stats':return <Resets alerts={false}/>
    case 'sync':return <Sync/>
    case 'backup':return <Backups/>
    default:return <Sheet title="设置"><div className="form-grid">
      <div className="setting-list">
        <Line icon={SquareStack} title={space==='demo'?'示例空间':'我的空间'} detail={space==='demo'?'示例不会混入你的个人记录，点击切换':'切换空间'} click={()=>open({type:'workspaces'})}/>
        <Line icon={Monitor} title="自动同步" detail={live.feed?'已配对 Windows · 管理额度来源':privateSync?'连接 Windows，读取 Codex 和 Google AI':'前往私密版连接 Windows'} click={()=>open({type:'live'})}/>
        {privateSync&&space==='personal'&&<Line icon={GitBranch} title="GitHub 项目" detail="发现仓库、同步进度和管理授权" click={()=>open({type:'github'})}/>}
        <Line icon={privateSync?CloudCheck:Database} title="数据与同步" detail={!privateSync?'仅此设备':status==='conflict'?'需要确认版本':'个人空间通过当前账号同步'} click={()=>open({type:'sync'})}/>
        <Line icon={FileJson} title="备份与迁移" detail="导出、分享或恢复 JSON 文件" click={()=>open({type:'backup'})}/>
      </div>
      <div className="setting-list">
        {privateSync&&space==='personal'&&<Line icon={Bell} title="系统通知" detail="额度、重置和新增模型" click={()=>open({type:'push'})}/>}
        <Line icon={Globe} title="官方模型动态" click={()=>open({type:'news'})}/>
        <Line icon={Smartphone} title="添加到主屏幕" click={()=>open({type:'install'})}/>
        <Line icon={Clock3} title="重置日程" detail="查看重置时间或导出日历提醒" click={()=>open({type:'stats'})}/>
        {!!data.subs.length&&stats.manual.some(v=>!v.sub.paused)&&<Line icon={ClipboardPaste} title="导入额度" click={()=>open({type:'editUsage',importMode:true})}/>}
        <Line icon={CircleHelp} title="额度的数据来源" click={()=>open({type:'usageHelp'})}/>
      </div>
      <p className="hint centered">QuotaFlow 2.0</p>
    </div></Sheet>
  }
}
