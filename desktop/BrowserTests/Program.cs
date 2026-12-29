using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace QuotaFlow
{
    internal static class Program
    {
        const string origin="https://quotaflow.example";
        const string page=@"<!doctype html>
          <meta charset=utf-8><title>WebView2 channel check</title>
          <script>
          const web=window.chrome.webview
          let count=0
          web.addEventListener('message',e=>{
            const m=e.data
            if(m.type==='tick' && m.device==='test'){
              if(++count===1)web.postMessage('minimize')
              else if(count===2)web.postMessage('collect')
            }
            if(m.type==='result' && m.device==='test')web.postMessage('complete')
          })
          web.postMessage('ready')
          </script>";
        [STAThread]
        static int Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var profile=Path.Combine(Path.GetTempPath(),"qf-chrome-"+Guid.NewGuid().ToString("N"));
            int result=1,reads=0,visits=0;
            using(var form=new Form{Width=590,Height=570})
            using(var view=new WebView2{Dock=DockStyle.Fill})
            using(var watchdog=new Timer{Interval=45000})
            using(var pulse=new Timer{Interval=800})
            {
                WebChannel channel=null;
                form.Controls.Add(view);
                watchdog.Tick+=(_,e)=>{Console.Error.WriteLine("WebView2 test timed out");form.Close();};
                pulse.Tick+=(_,e)=>channel?.Pulse();
                form.Shown+=async (_,e)=>{
                    try
                    {
                        watchdog.Start();
                        var env=await CoreWebView2Environment.CreateAsync(null,profile);
                        await view.EnsureCoreWebView2Async(env);
                        var core=view.CoreWebView2;
                        Console.WriteLine("Running WebView2 "+env.BrowserVersionString);
                        core.Settings.AreHostObjectsAllowed=false;
                        core.AddWebResourceRequestedFilter(origin+"/*",CoreWebView2WebResourceContext.All);
                        core.WebResourceRequested+=(source,req)=>{
                            if(req.Request.Uri==origin+"/desktop" && ++visits==1)
                            {
                                req.Response=env.CreateWebResourceResponse(new MemoryStream(new byte[0]),503,
                                    "Service Unavailable","Content-Type: text/plain; charset=utf-8");
                                return;
                            }
                            req.Response=env.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes(page)),200,
                                "OK","Content-Type: text/html; charset=utf-8");
                        };
                        channel=new WebChannel(core,origin,"test",async ()=>{
                            if(form.Visible)throw new Exception("Expected a hidden window");
                            await Task.Delay(90);
                            reads++;
                            return new {type="result",device="test"};
                        });
                        core.WebMessageReceived+=(source,arg)=>{
                            var msg=arg.TryGetWebMessageAsString();
                            if(msg=="minimize"){form.Hide();}
                            if(msg=="complete"&&visits==2&&reads==1&&!form.Visible)
                            {
                                result=0;
                                Console.WriteLine("OK automatic recovery from a failed initial request");
                                Console.WriteLine("OK native heartbeat and async quota response while hidden");
                                form.BeginInvoke(new Action(()=>form.Close()));
                            }
                        };
                        pulse.Start();
                        core.Navigate(origin+"/desktop");
                    }
                    catch(Exception ex){Console.Error.WriteLine(ex.GetType().Name+" "+ex.Message);form.Close();}
                };
                form.FormClosing+=(_,e)=>channel?.Dispose();
                Application.Run(form);
            }
            return result;
        }
    }
}
