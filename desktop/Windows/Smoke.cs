using System;
using System.Net;
using System.IO;
using System.Text;
using System.Windows.Forms;
using Newtonsoft.Json.Linq;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace QuotaFlow
{
    // Runs only in the Windows release check. No user profile, CLI or cloud account is used.
    internal static class Smoke
    {
        internal static int Run()
        {
            try
            {
                const string origin="https://example.test";
                if(!WebChannel.Trusted(origin+"/desktop",origin)||WebChannel.Trusted(origin+"/desktop/other",origin)||
                    WebChannel.Trusted("https://different.test/desktop",origin)||Location.Validate(origin)!=null)return 1;
                using(var form=new Form())
                using(var view=new WebView2())
                {
                    form.Controls.Add(view);
                    if(typeof(CoreWebView2).Assembly.GetName().Name!="Microsoft.Web.WebView2.Core")return 2;
                }
                using(var bridge=new LocalBridge(origin,Guid.NewGuid().ToString("N"),
                    ()=>System.Threading.Tasks.Task.FromResult((object)new {type="result"})))
                {
                    var link=bridge.Address.Split('#')[1].Split('.');
                    var url="http://127.0.0.1:"+link[0]+"/";
                    var client=new WebClient{Proxy=null};
                    client.Headers["Origin"]=origin;
                    try{client.DownloadString(url+"hello");return 3;}
                    catch(WebException e){if((e.Response as HttpWebResponse)?.StatusCode!=HttpStatusCode.Forbidden)return 4;}
                    client.Headers["X-QuotaFlow-Local"]=link[1];
                    if((string)JObject.Parse(client.DownloadString(url+"hello"))["type"]!="tick")return 5;
                    if((string)JObject.Parse(client.DownloadString(url+"collect"))["type"]!="result")return 6;
                    client.Headers["Origin"]="https://different.test";
                    try{client.DownloadString(url+"collect");return 7;}
                    catch(WebException e){if((e.Response as HttpWebResponse)?.StatusCode!=HttpStatusCode.Forbidden)return 8;}
                }
                return 0;
            }
            catch(Exception ex)
            {
                Console.Error.WriteLine(ex.GetType().Name);
                return 9;
            }
        }
    }
}
