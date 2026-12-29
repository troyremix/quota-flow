declare const DESKTOP_JS:string

// This page is separate from the dashboard. It can request exactly one
// operation from the native client: collect sanitized quota and model readings.
const html=`<!doctype html>
<html lang="zh-Hans"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QuotaFlow · Windows 同步助手</title>
<style>
:root{
  color-scheme:light dark;--bg:#f5f5f7;--panel:#fff;--text:#1a1b1e;--muted:#62646d;--line:#ebebed;
  --ok:#087b54;--warn:#aa4f08;--accent:#0668d8;--on:#fff
}
@media(prefers-color-scheme:dark){
  :root{--bg:#101113;--panel:#1c1d20;--text:#f4f5f6;--muted:#b4b5bd;--line:#34363a;--ok:#61d7aa;--warn:#ffbe77;--accent:#80b9ff;--on:#151619}
}
*{box-sizing:border-box}
body{font:15px/1.55 "Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif;margin:0;background:var(--bg);color:var(--text);font-variant-numeric:tabular-nums}
main{max-width:630px;padding:24px 26px 18px;margin:auto}
header,.line,.buttons,.logo,.usage{display:flex;align-items:center;gap:10px}
header,.line{justify-content:space-between}
header strong{font-size:21px;letter-spacing:-1px}
header small,footer{font-size:13px;color:var(--muted)}
h1{font-size:25px;letter-spacing:-.5px;line-height:1.35;margin:24px 0 5px}
p{margin:6px 0 18px;color:var(--muted);font-size:14px}
article{background:var(--panel);padding:17px 20px;border-radius:21px;margin-top:12px}
.line b{font-size:17px;letter-spacing:-.2px}
.line>span{font-size:13px;color:var(--muted);display:inline-flex;align-items:center;gap:7px}
.line>.good{color:var(--ok)}
.line>.bad,#warning{color:var(--warn)}
.good:before,.bad:before{content:"";background:currentColor;border-radius:50%;width:7px;height:7px}
article>div+div{color:var(--muted);margin-top:7px;font-size:14px}
.usage{gap:6px 20px;flex-wrap:wrap}
.usage+.usage{margin-top:8px;border-top:1px solid var(--line);padding-top:8px}
.usage>span{width:92px}
.usage>div{display:flex;flex:1;flex-wrap:wrap;gap:4px 22px}
.usage b{color:var(--text);font-size:15px;font-weight:600;white-space:nowrap;margin-left:6px}
.buttons{margin-top:20px}
button{border-radius:30px;min-height:43px;padding:9px 21px;background:var(--text);border:none;color:var(--on);font:inherit;font-weight:550;cursor:pointer}
button.secondary{background:var(--panel);color:var(--text)}
button:disabled{opacity:.64;cursor:wait}
button:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
#warning:empty{display:none}
footer{margin-top:17px}
details{font-size:14px;color:var(--muted)}
details:not(:empty){padding-top:10px;margin-top:10px;border-top:1px solid var(--line)}
summary{cursor:pointer;color:var(--accent)}
details p{margin:7px 0 0}
#activity{font-size:13px;margin-bottom:5px}
@media(max-width:480px){main{padding:17px}article{padding:16px}.line{flex-wrap:wrap}header small{display:none}.usage>span{width:100%}}
</style></head><body>
<main>
  <header><div class="logo"><img src="/icons/quota.svg" width="31" height="31" alt=""><strong>QuotaFlow</strong></div><small id="version">Windows 同步助手</small></header>
  <h1 id="title">正在检查连接…</h1>
  <p id="hint">请在 Windows 同步助手中打开此页面，使用和手机相同的 ChatGPT 账号。</p>
  <article><div class="line"><b>Codex</b><span id="codex-badge">等待连接</span></div><div id="codex-text">通过本机 Codex CLI 查询订阅额度。</div><details id="codex-models"></details></article>
  <article><div class="line"><b>Google AI · Antigravity</b><span id="gemini-badge">等待连接</span></div><div id="gemini-text">通过本机 Antigravity CLI 查询各模型组额度。</div><details id="gemini-models"></details></article>
  <div class="buttons"><button id="pair" hidden>连接这台电脑</button><button id="sync" hidden>立即同步</button><button id="stop" class="secondary" hidden>断开连接</button></div>
  <p id="warning" role="status"></p>
  <p id="activity"></p><footer>额度约每分钟更新，模型约每 15 分钟检查。登录信息和对话内容留在电脑。关闭窗口后助手留在托盘，退出助手或电脑休眠后暂停更新。</footer>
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
