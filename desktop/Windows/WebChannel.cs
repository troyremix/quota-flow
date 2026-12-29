using System;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Newtonsoft.Json;

namespace QuotaFlow
{
    // A page can only announce that it is ready, or request one fixed
    // sampling operation. Revalidate the top page on both sides of the await.
    internal sealed class WebChannel : IDisposable
    {
        readonly CoreWebView2 core;
        readonly string origin;
        readonly string tick;
        readonly Func<Task<object>> collect;
        bool ready,disposed;
        long navigation;

        public WebChannel(CoreWebView2 core,string origin,string device,Func<Task<object>> collect)
        {
            this.core=core;
            this.origin=origin;
            this.collect=collect;
            tick=JsonConvert.SerializeObject(new {type="tick",device});
            core.NavigationStarting+=Starting;
            core.WebMessageReceived+=Receive;
        }

        internal static bool Trusted(string source,string origin)
        {
            return !string.IsNullOrEmpty(origin) && string.Equals(source,origin+"/desktop",StringComparison.Ordinal);
        }

        void Starting(object sender,CoreWebView2NavigationStartingEventArgs args)
        {
            ready=false;
            navigation++;
        }
        public void Pulse()
        {
            try
            {
                if(!disposed&&ready&&Trusted(core.Source,origin))core.PostWebMessageAsJson(tick);
            }
            catch{ready=false;}
        }
        async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs args)
        {
            try
            {
                if(disposed||!Trusted(core.Source,origin)||!Trusted(args.Source,origin))return;
                var command=args.TryGetWebMessageAsString();
                if(command=="ready"){ready=true;Pulse();return;}
                if(command!="collect"||!ready)return;
                var before=navigation;
                var result=await collect();
                if(!disposed&&ready&&before==navigation&&result!=null&&Trusted(core.Source,origin))
                    core.PostWebMessageAsJson(JsonConvert.SerializeObject(result));
            }
            catch{ /* A closed or navigating view has no recipient. */ }
        }
        public void Dispose()
        {
            disposed=true;
            try
            {
                core.NavigationStarting-=Starting;
                core.WebMessageReceived-=Receive;
            }
            catch{ /* Browser process may already have exited. */ }
        }
    }
}
