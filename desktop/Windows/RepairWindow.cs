using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace QuotaFlow
{
    // Native-only recovery. There is no web command for downloads or login.
    internal sealed class RepairWindow : Form
    {
        readonly Func<bool,Task<Reading>> probe;
        readonly Func<bool,string> path;
        readonly Action updated;
        readonly CancellationTokenSource stop=new CancellationTokenSource();
        readonly Button again,repair;
        readonly Button[] login=new Button[2];
        readonly Label[] result=new Label[2];
        readonly Label footer;
        readonly string[] status={"",""};
        bool working;
        static readonly Color blue=Color.FromArgb(37,99,235),ink=Color.FromArgb(20,37,66),
            muted=Color.FromArgb(77,95,128),green=Color.FromArgb(10,121,87),amber=Color.FromArgb(149,72,16);

        public RepairWindow(Func<bool,Task<Reading>> probe,Func<bool,string> path,Action updated,bool auto)
        {
            this.probe=probe;
            this.path=path;
            this.updated=updated;
            Text="QuotaFlow  ·  检测与修复";
            StartPosition=FormStartPosition.CenterParent;
            Font=new Font("Microsoft YaHei UI",10F);
            BackColor=Color.FromArgb(244,247,253);
            ForeColor=ink;
            FormBorderStyle=FormBorderStyle.FixedDialog;
            MaximizeBox=false;
            MinimizeBox=false;
            AutoScroll=true;
            AutoScaleMode=AutoScaleMode.Dpi;
            AutoScaleDimensions=new SizeF(96,96);
            ClientSize=new Size(548,502);
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            MakeText(this,"连接官方客户端",24,18,490,35,16,true,ink);
            MakeText(this,"先检测这台电脑。只读取订阅额度，不会发起模型对话。",25,57,499,27,9.8F,false,muted);
            for(int i=0;i<2;i++)
            {
                var index=i;
                var card=new Panel{Left=24,Top=95+i*119,Width=500,Height=108,BackColor=Color.White};
                Controls.Add(card);
                MakeText(card,i==0?"Codex":"Google AI · Antigravity",16,14,333,26,12,true,ink);
                result[i]=MakeText(card,"等待检测",16,46,360,56,9.5F,false,muted);
                login[i]=MakeButton(card,"官方登录",377,34,108,()=>SignIn(index),false);
            }
            footer=MakeText(this,"",25,341,498,57,9.6F,false,muted);
            again=MakeButton(this,"重新检测",24,403,128,()=>Run(false),false);
            repair=MakeButton(this,"一键修复并同步",163,403,230,()=>Run(true),true);
            MakeButton(this,"返回助手",404,403,120,()=>{Close();return Task.CompletedTask;},false);
            MakeText(this,"工具保存在本机。账号登录只在官方客户端和浏览器中完成。",25,460,500,32,9F,false,muted);
            Shown+=async (_,e)=>await Run(auto);
            FormClosing+=(_,e)=>stop.Cancel();
        }
        static Label MakeText(Control parent,string text,int x,int y,int w,int h,float size,bool bold,Color color)
        {
            var label=new Label{Text=text,Left=x,Top=y,Width=w,Height=h,ForeColor=color,
                Font=new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular),UseMnemonic=false};
            parent.Controls.Add(label);
            return label;
        }
        static Button MakeButton(Control parent,string title,int x,int y,int width,Func<Task> action,bool primary)
        {
            var b=new Button{Text=title,Left=x,Top=y,Width=width,Height=42,
                BackColor=primary?blue:Color.FromArgb(229,238,255),ForeColor=primary?Color.White:Color.FromArgb(30,78,166),
                Cursor=Cursors.Hand,FlatStyle=FlatStyle.Flat,UseVisualStyleBackColor=false};
            b.FlatAppearance.BorderSize=0;
            b.Click+=async (_,e)=>await action();
            parent.Controls.Add(b);
            return b;
        }

        internal static string Hint(string code)
        {
            switch(code)
            {
                case "login":return "需要登录。请点右侧「官方登录」，在浏览器中授权。";
                case "account":return "当前登录方式不支持订阅额度。请选择个人订阅账号。";
                case "missing":return "未找到命令行工具。可一键补齐。";
                case "network":return "连不上服务。请检查本机网络、代理和防火墙。";
                case "access":return "访问被拒绝。请检查客户端权限和账号访问范围。";
                case "config":return "客户端配置有误。请在官方客户端中检查配置。";
                case "busy":return "平台暂时限制查询频率。助手会自动重试。";
                case "start":return "客户端无法启动。可改用已校验的官方便携版。";
                case "handshake":return "Codex 初始化失败，可尝试修复工具版本。";
                case "response":return "额度接口未返回结果，请检查客户端登录和网络。";
                case "unavailable":return "平台没有提供订阅额度。请核对当前账号和套餐。";
                case "timeout":return "查询超时。请确认网络可用，稍后重试。";
                case "format":return "工具版本可能不兼容，可尝试修复。";
                default:return "本机查询失败。可尝试修复或在官方客户端重新登录。";
            }
        }
        void Busy(bool value)
        {
            working=value;
            if(IsDisposed)return;
            again.Enabled=repair.Enabled=!value;
            for(int i=0;i<2;i++)login[i].Enabled=!value&&status[i]!="ok"&&File.Exists(path(i==0));
        }
        void ShowLine(int i,string message,Color color)
        {
            if(IsDisposed||stop.IsCancellationRequested)return;
            result[i].ForeColor=color;
            result[i].Text=message;
        }
        static string Describe(Reading r)
        {
            if(r.status!="ok")return Hint(r.status);
            return "已读取 · "+String.Join("  /  ",r.windows.OrderByDescending(
                w=>w.group=="codex"||w.group=="gemini").ThenBy(w=>w.minutes??int.MaxValue).Take(2).Select(w=>{
                string name=w.minutes==300?"5 小时":w.minutes==10080?"每周":w.minutes==1440?"每日":"当前";
                return name+"剩 "+(w.left.HasValue?w.left.Value.ToString("0.####")+"%":w.amount+" 次");
            }));
        }
        async Task Check(int i,bool install)
        {
            bool codex=i==0;
            try
            {
                ShowLine(i,"正在查询…",muted);
                var reading=await probe(codex);
                if(stop.IsCancellationRequested)return;
                if(install&&NeedsTool(reading.status)&&!String.Equals(path(codex),OfficialTools.Target(OfficialTools.Root,codex),StringComparison.OrdinalIgnoreCase))
                {
                    var progress=new Progress<string>(message=>ShowLine(i,message,blue));
                    await Task.Run(()=>OfficialTools.Install(OfficialTools.Root,codex,progress,stop.Token));
                    if(stop.IsCancellationRequested)return;
                    ShowLine(i,"文件已校验，正在重新查询…",blue);
                    reading=await probe(codex);
                }
                status[i]=reading.status;
                ShowLine(i,Describe(reading),reading.status=="ok"?green:amber);
            }
            catch(InvalidDataException){status[i]="download";ShowLine(i,"文件与官方校验值不符，已停止安装。请检查网络后重试。",amber);}
            catch(HttpRequestException){status[i]="download";ShowLine(i,"官方文件下载失败。请检查 GitHub 或 Google 的网络连接。",amber);}
            catch(OperationCanceledException){status[i]="download";ShowLine(i,"下载超时。请检查网络后重试。",amber);}
            catch(IOException){status[i]="download";ShowLine(i,"下载中断或无法写入。请检查网络和磁盘空间。",amber);}
            catch(Exception){status[i]="failed";ShowLine(i,"无法完成修复。请检查本机网络和应用目录权限。",amber);}
        }
        internal static bool NeedsTool(string code)
        {
            return code=="missing"||code=="format"||code=="start"||code=="handshake"||code=="failed"||code=="response";
        }
        void Completed()
        {
            Busy(false);
            if(stop.IsCancellationRequested||IsDisposed)return;
            int count=status.Count(x=>x=="ok");
            footer.ForeColor=count==2?green:muted;
            footer.Text=count==2?"两项都已读取。已配对的助手将自动同步，请返回助手查看上报时间。":
                status.Any(x=>x=="login"||x=="account")?"请用对应的订阅账号完成官方登录。登录后自动重查，已成功的服务仍会同步。":
                status.Any(x=>NeedsTool(x)||x=="download")?"一键修复仅在需要时从 OpenAI 和 Google 下载工具，最多约 543 MB。保留原有配对。":
                "已成功读取 "+count+" 项。请根据上方提示操作，再点「重新检测」。";
            updated();
        }
        async Task Run(bool install)
        {
            if(working||IsDisposed)return;
            Busy(true);
            footer.ForeColor=muted;
            footer.Text=install?"只补齐缺失或无法工作的工具。下载期间请保持窗口打开。":"正在分别检查 Codex 和 Antigravity…";
            try{await Task.WhenAll(Check(0,install),Check(1,install));}
            finally{Completed();}
        }
        async Task SignIn(int i)
        {
            if(working||IsDisposed)return;
            string program=path(i==0);
            if(!File.Exists(program)){await Run(false);return;}
            Busy(true);
            footer.Text="请在官方客户端或浏览器里完成登录。不要将登录码发给任何人。";
            try
            {
                ShowLine(i,i==0?"请使用 ChatGPT 订阅账号登录。":"请使用个人 Google 订阅账号登录。",blue);
                using(var p=Process.Start(new ProcessStartInfo(program,"login"){UseShellExecute=true,
                    WorkingDirectory=Path.GetDirectoryName(program),WindowStyle=ProcessWindowStyle.Normal}))
                {
                    if(p!=null)await Task.Run(()=>p.WaitForExit());
                }
                if(!stop.IsCancellationRequested)await Check(i,false);
            }
            catch{ShowLine(i,"无法打开登录窗口，请在官方客户端中登录。",amber);}
            finally{Completed();}
        }
    }
}
