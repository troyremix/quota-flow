declare const DESKTOP_JS:string

// This page is separate from the dashboard. It can request exactly one
// operation from the native client: collect sanitized quota readings.
const html=`<!doctype html>
<html lang="zh-Hans"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QuotaFlow · Windows 同步助手</title>
<style>
*{box-sizing:border-box}body{font:15px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif;margin:0;background:#f4f7fd;color:#142542}
main{max-width:620px;padding:26px 26px 18px;margin:auto}header,.line,.buttons,.logo{display:flex;align-items:center;gap:10px}header{justify-content:space-between}header strong{font-size:22px;letter-spacing:-.8px}header span{color:#2970ee}header small{font-size:13px;color:#61708b}
h1{font-size:23px;line-height:1.4;margin:28px 0 5px}p{margin:6px 0 15px;color:#566680}article{background:white;border:1px solid #dce6f6;padding:18px 19px;border-radius:16px;margin-top:14px}.line{justify-content:space-between;gap:12px}
article b{font-size:17px}article span{font-size:13px;color:#3968ae;background:#eef4ff;padding:3px 9px;border-radius:8px}
article p{margin-bottom:0;font-size:14px}.good{color:#158061;background:#e6f8ef}.bad{color:#99430d;background:#fff2e8}
.buttons{margin-top:20px}button{border-radius:10px;padding:11px 18px;background:#2868ed;border:none;color:white;font:600 15px "Microsoft YaHei UI",sans-serif;cursor:pointer}
button.secondary{background:#fff;color:#345880;border:1px solid #d0daec}button:disabled{opacity:.6;cursor:wait}
small,footer{font-size:13px;color:#64728e}footer{margin-top:18px}a{color:#285cbd}#warning{color:#9e4815;font-size:14px}
@media(max-width:400px){main{padding:16px}article{padding:13px}.line{flex-wrap:wrap}header small{display:none}}
</style></head><body>
<main>
  <header><div class="logo"><img src="/icons/quota.svg" width="34" height="34" alt=""><strong>Quota<span>Flow</span></strong></div><small>Windows 同步助手</small></header>
  <h1 id="title">正在检查连接…</h1>
  <p id="hint">请在 Windows 同步助手中打开此页面，使用和手机相同的 ChatGPT 账号。</p>
  <article><div class="line"><b>Codex</b><span id="codex-badge">等待连接</span></div><p id="codex-text">通过本机 Codex CLI 查询 5 小时和每周额度。</p></article>
  <article><div class="line"><b>Google AI · Antigravity</b><span id="gemini-badge">等待连接</span></div><p id="gemini-text">通过本机 agy CLI 分别查询各模型组的额度。</p></article>
  <div class="buttons"><button id="pair" hidden>连接这台电脑</button><button id="sync" hidden>立即同步</button><button id="stop" class="secondary" hidden>断开连接</button></div>
  <p id="warning" role="status"></p>
  <footer>只发送额度、重置时间和同步状态。登录信息由官方客户端保管。关闭窗口后助手会留在系统托盘，退出助手或电脑休眠后停止更新。</footer>
</main><script src="/desktop.js"></script></body></html>`

export function desktopResponse(path:string,head=false){
  const js=path==='/desktop.js'
  return new Response(head?null:js?DESKTOP_JS:html,{headers:{
    'Content-Type':js?'text/javascript;charset=utf-8':'text/html;charset=utf-8',
    'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self' http://127.0.0.1:*; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
  }})
}
