using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace QuotaFlow
{
    internal static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if(Array.IndexOf(args,"--self-test")>=0)return Smoke.Run();
            if(Array.IndexOf(args,"--self-test-clients")>=0&&Environment.GetEnvironmentVariable("GITHUB_ACTIONS")=="true")
                return Task.Run(Smoke.OfficialClients).GetAwaiter().GetResult();
            using(var instance = new Mutex(true,@"Local\QuotaFlowSync-3EC6C339",out bool owner))
            {
                if(!owner)
                {
                    MessageBox.Show("同步助手已在运行。请在任务栏右下角的系统托盘中单击 QuotaFlow。","QuotaFlow");
                    return 0;
                }
                try
                {
                    using(var window = new Dashboard(Array.IndexOf(args,"--tray")>=0,Array.IndexOf(args,"--repair")>=0,Array.IndexOf(args,"--check")>=0))
                        Application.Run(window);
                    return 0;
                }
                catch
                {
                    MessageBox.Show("无法启动助手。请先完整解压下载包，并确认可以写入本机应用数据文件夹。","QuotaFlow");
                    return 1;
                }
            }
        }
    }

    internal sealed partial class Dashboard : Form
    {
        const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
        const string RunName="QuotaFlowSync";
        static readonly string Folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"QuotaFlowSync");
        readonly string addressFile=Path.Combine(Folder,"site.txt");
        readonly string device;
        readonly object readLock = new object();
        readonly Stopwatch time = Stopwatch.StartNew();
        long previous = -15000;
        bool busy,quitting,disposed;
        WebChannel channel;
        string origin;
        WebView2 web;
        LocalBridge bridge;
        readonly System.Windows.Forms.Timer pulse=new System.Windows.Forms.Timer{ Interval=10000 };
        readonly NotifyIcon tray=new NotifyIcon();
        readonly Panel body=new Panel{Dock=DockStyle.Fill};
        readonly Label locationBar=new Label{AutoEllipsis=true,Dock=DockStyle.Top,Height=28,TextAlign=ContentAlignment.MiddleLeft,Padding=new Padding(12,0,8,0),ForeColor=Color.FromArgb(60,83,118),BackColor=Color.White};
        readonly FlowLayoutPanel toolbar=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=58,Padding=new Padding(9,8,0,0),BackColor=Color.White,WrapContents=false};

        public Dashboard(bool minimize,bool repair=false,bool check=false)
        {
            Directory.CreateDirectory(Folder);
            var idFile=Path.Combine(Folder,"device.txt");
            if(!File.Exists(idFile)||!Guid.TryParseExact(File.ReadAllText(idFile).Trim(),"N",out var id))
            {
                id=Guid.NewGuid();
                File.WriteAllText(idFile,id.ToString("N"));
            }
            device=id.ToString("N");
            if(File.Exists(addressFile))origin=QuotaFlow.Location.Validate(File.ReadAllText(addressFile));
            Text="QuotaFlow  ·  Windows 同步助手  "+Application.ProductVersion.Split('+')[0];
            Font=new Font("Microsoft YaHei UI",10F);
            AutoScaleMode=AutoScaleMode.Dpi;
            AutoScaleDimensions=new SizeF(96,96);
            BackColor=Color.FromArgb(244,247,253);
            ForeColor=Color.FromArgb(20,37,66);
            StartPosition=FormStartPosition.CenterScreen;
            ClientSize=new Size(600,730);
            MinimumSize=new Size(535,520);
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Controls.AddRange(new Control[]{body,locationBar,toolbar});
            ConfigureTray();
            pulse.Tick+=(_,e)=>channel?.Pulse();
            Shown+=async (_,e)=>{
                if(repair||check)BeginInvoke(new Action(()=>Repair(repair)));
                if(origin==null){Setup();return;}
                // WebView2 needs a created parent window, even on tray startup.
                if(minimize)Opacity=0;
                await Connect();
                if(minimize&&!disposed){Hide();Opacity=1;}
            };
            FormClosing+=(_,e)=>{
                if(!quitting && e.CloseReason==CloseReason.UserClosing)
                {
                    e.Cancel=true;
                    Hide();
                    tray.ShowBalloonTip(2500,"QuotaFlow 仍在运行","单击托盘图标查看额度。右键可退出同步助手。",ToolTipIcon.Info);
                }
            };
            Resize+=(_,e)=>{if(WindowState==FormWindowState.Minimized)Hide();};
        }

        readonly string activityFile=Path.Combine(Folder,"activity-opt-in-v2.txt");
        volatile bool recordActivity;
        readonly long[] nextModels={0,0},nextActivity={0,0};
        void ScanNow()
        {
            lock(readLock){
                previous=-15000;
                nextModels[0]=nextModels[1]=nextActivity[0]=nextActivity[1]=0;
            }
            channel?.RequestRefresh();
            bridge?.RequestRefresh();
        }

        void ConfigureTray()
        {
            tray.Icon=Icon;
            tray.Text="QuotaFlow · 同步助手";
            tray.ContextMenuStrip=new ContextMenuStrip();
            tray.ContextMenuStrip.Items.Add("打开同步助手",null,(_,e)=>RestoreWindow());
            recordActivity=File.Exists(activityFile);
            tray.ContextMenuStrip.Items.Add("立即检测模型",null,(_,e)=>ScanNow());
            var toggle=new ToolStripMenuItem("自动记录会话"){Checked=recordActivity};
            toggle.Click+=(_,e)=>{
                try{
                    if(!recordActivity)
                    {
                        if(MessageBox.Show("从这台电脑的官方客户端读取近期会话列表，每个平台最多 80 条。只同步匿名编号和最后活动时间到私密版，不上传标题、正文、路径或原始编号。Antigravity 可能包含本机其他账号的会话。关闭后停止新增，已同步的记录保留。确定开启？",
                            "自动记录会话",MessageBoxButtons.YesNo,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                        File.WriteAllText(activityFile,"enabled");
                    }
                    else File.Delete(activityFile);
                    recordActivity=toggle.Checked=!recordActivity;
                    ScanNow();
                }catch{MessageBox.Show("更改未能保存，请检查本机文件夹。",Text);}
            };
            tray.ContextMenuStrip.Items.Add(toggle);
            tray.ContextMenuStrip.Items.Add("检测并修复",null,(_,e)=>Repair(false));
            tray.ContextMenuStrip.Items.Add("退出助手",null,(_,e)=>{quitting=true;Close();});
            tray.MouseClick+=(_,e)=>{if(e.Button==MouseButtons.Left)RestoreWindow();};
            tray.Visible=true;
        }

        void RestoreWindow()
        {
            Show();
            WindowState=FormWindowState.Normal;
            Activate();
            channel?.Pulse();
        }

        void StopClient()
        {
            pulse.Stop();
            channel?.Dispose();
            channel=null;
            bridge?.Dispose();
            bridge=null;
            web?.Dispose();
            web=null;
            while(body.Controls.Count>0)body.Controls[0].Dispose();
        }

        protected override void Dispose(bool disposing)
        {
            if(disposing&&!disposed)
            {
                disposed=true;
                StopClient();
                pulse.Dispose();
                tray.Visible=false;
                tray.ContextMenuStrip?.Dispose();
                tray.Dispose();
            }
            base.Dispose(disposing);
        }

        async Task<object> Collect()
        {
            lock(readLock)
            {
                if(disposed||busy||time.ElapsedMilliseconds-previous<13500)return null;
                previous=time.ElapsedMilliseconds;
                busy=true;
            }
            try
            {
                var codex=Task.Run(()=>Observe(true));
                var gemini=Task.Run(()=>Observe(false));
                await Task.WhenAll(codex,gemini).ConfigureAwait(false);
                bool enabled=recordActivity;
                if(!enabled){codex.Result.Extra.activity=null;gemini.Result.Extra.activity=null;}
                return new {type="result",device,
                    report=new {codex=codex.Result.Usage,gemini=gemini.Result.Usage},
                    extra=new {version=2,auto=enabled,codex=codex.Result.Extra,gemini=gemini.Result.Extra}};
            }
            finally{lock(readLock){busy=false;}}
        }
        async Task<(Reading Usage,Discovery Extra)> Observe(bool codex)
        {
            int i=codex?0:1;
            var usage=await Sample(codex).ConfigureAwait(false);
            var extra=new Discovery();
            if(usage.status!="ok")
            {
                lock(readLock)nextModels[i]=0;
                return (usage,extra);
            }
            bool models,sessions;
            lock(readLock){
                models=time.ElapsedMilliseconds>=nextModels[i];
                sessions=recordActivity&&time.ElapsedMilliseconds>=nextActivity[i];
            }
            try{extra=await Collector.Discover(executables[i],codex,device,models,sessions).ConfigureAwait(false);}
            catch{ /* A catalog failure must never suppress a valid balance. */ }
            lock(readLock){
                if(models)nextModels[i]=time.ElapsedMilliseconds+(extra.catalog?.status=="ok"?15:2)*60000;
                if(sessions)nextActivity[i]=time.ElapsedMilliseconds+3*60000;
            }
            return (usage,extra);
        }
        readonly string[] executables=new string[2];
        readonly SemaphoreSlim[] checking={new SemaphoreSlim(1),new SemaphoreSlim(1)};
        RepairWindow repairWindow;
        async Task<Reading> Sample(bool codex,bool rescan=false)
        {
            int index=codex?0:1;
            await checking[index].WaitAsync().ConfigureAwait(false);
            try
            {
                if(rescan||!File.Exists(executables[index]))executables[index]=QuotaFlow.Location.Resolve(codex);
                return await Collector.Read(executables[index],codex).ConfigureAwait(false);
            }
            catch{return Reading.Error("failed");}
            finally{checking[index].Release();}
        }
        void Repair(bool auto)
        {
            RestoreWindow();
            if(repairWindow==null||repairWindow.IsDisposed)
            {
                repairWindow=new RepairWindow(
                    codex=>Task.Run(()=>Sample(codex,true)),
                    codex=>executables[codex?0:1],
                    ()=>{
                        if(disposed)return;
                        ScanNow();
                    },auto);
                repairWindow.Show(this);
            }
            else repairWindow.Activate();
        }

        async Task Connect()
        {
            StopClient();
            SetControls();
            Message("正在连接私密版…","首次启动可能需要几秒钟。");
            var view=new WebView2{Dock=DockStyle.Fill};
            web=view;
            try
            {
                var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Folder,"Browser"));
                if(disposed||view!=web)return;
                body.Controls.Add(view);
                view.BringToFront();
                await view.EnsureCoreWebView2Async(environment);
                if(disposed||view!=web)return;
                var core=view.CoreWebView2;
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.IsPasswordAutosaveEnabled=false;
                core.Settings.IsGeneralAutofillEnabled=false;
                core.Settings.AreDevToolsEnabled=false;
                core.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
                core.NavigationStarting+=(_,e)=>{
                    if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out var url)||url.Scheme!="https"||!url.IsDefaultPort||!String.IsNullOrEmpty(url.UserInfo))
                    {e.Cancel=true;return;}
                    locationBar.Text="安全连接    "+url.GetLeftPart(UriPartial.Authority);
                };
                core.NavigationCompleted+=(_,e)=>{
                    if(disposed||web!=view)return;
                    if(!e.IsSuccess||e.HttpStatusCode>=500){locationBar.Text="加载失败。请检查网络，或使用下方的「浏览器连接」。";return;}
                    if(Uri.TryCreate(core.Source,UriKind.Absolute,out var url) && url.GetLeftPart(UriPartial.Authority)==origin && url.AbsolutePath=="/")
                        core.Navigate(origin+"/desktop");
                };
                channel=new WebChannel(core,origin,device,Collect);
                pulse.Start();
                core.Navigate(origin+"/desktop");
            }
            catch
            {
                if(disposed||web!=view)return;
                StopClient();
                Message("无法打开内嵌登录页","请点下方「浏览器连接」。也可以安装或更新 Microsoft Edge WebView2 运行时，再点「重新登录」。");
            }
        }

        void UseBrowser()
        {
            try
            {
                if(bridge==null)
                {
                    var candidate=new LocalBridge(origin,device,Collect);
                    StopClient();
                    bridge=candidate;
                    locationBar.Text="系统浏览器模式    "+origin;
                    Message("请在浏览器里完成连接","请在系统浏览器登录和手机相同的账号，允许访问本机网络，然后选择「连接这台电脑」。\n\n若登录后没有出现连接按钮，请再点一次下方的「浏览器连接」。\n\n同步期间请保持助手和该标签页打开。浏览器休眠可能会延迟刷新。点「重新登录」可切回内嵌模式。");
                }
                Process.Start(new ProcessStartInfo(bridge.Address){UseShellExecute=true});
            }
            catch
            {
                MessageBox.Show("无法打开浏览器或连接本机回环地址。请检查默认浏览器，或点击「重新登录」使用内嵌模式。",Text);
            }
        }
    }
}
