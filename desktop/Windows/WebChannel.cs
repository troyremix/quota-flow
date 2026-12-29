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
        ulong? destination;
        int retryPulses,delay=2;

        public WebChannel(CoreWebView2 core,string origin,string device,Func<Task<object>> collect)
        {
            this.core=core;
            this.origin=origin;
            this.collect=collect;
            tick=JsonConvert.SerializeObject(new {type="tick",device});
            core.NavigationStarting+=Starting;
            core.NavigationCompleted+=Completed;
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
            retryPulses=0;
            destination=Trusted(args.Uri,origin)?args.NavigationId:(ulong?)null;
            if(!destination.HasValue)delay=2;
        }
        void Completed(object sender,CoreWebView2NavigationCompletedEventArgs args)
        {
            // At Windows startup the network may become available after the
            // tray app starts. Never interrupt sign-in or retry a 401/403.
            if(disposed||args.NavigationId!=destination||ready)return;
            if(args.HttpStatusCode>=400&&args.HttpStatusCode<500)return;
            var error=args.WebErrorStatus;
            if(args.HttpStatusCode>=500 || error==CoreWebView2WebErrorStatus.HostNameNotResolved ||
                error==CoreWebView2WebErrorStatus.CannotConnect || error==CoreWebView2WebErrorStatus.Disconnected ||
                error==CoreWebView2WebErrorStatus.Timeout || error==CoreWebView2WebErrorStatus.ConnectionAborted ||
                error==CoreWebView2WebErrorStatus.ConnectionReset || error==CoreWebView2WebErrorStatus.ServerUnreachable ||
                error==CoreWebView2WebErrorStatus.UnexpectedError)
            {
                retryPulses=delay;
                delay=Math.Min(6,delay*2);
            }
        }
        public void RequestRefresh()
        {
            // Only a local, user-initiated repair can request this extra read.
            try
            {
                if(!disposed&&ready&&Trusted(core.Source,origin))core.PostWebMessageAsJson("{\"type\":\"resample\"}");
            }
            catch{ready=false;}
        }
        public void Pulse()
        {
            try
            {
                if(disposed)return;
                if(ready&&Trusted(core.Source,origin))core.PostWebMessageAsJson(tick);
                else if(!ready&&retryPulses>0&&--retryPulses==0)core.Navigate(origin+"/desktop");
            }
            catch{ready=false;}
        }
        async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs args)
        {
            try
            {
                if(disposed||!Trusted(core.Source,origin)||!Trusted(args.Source,origin))return;
                var command=args.TryGetWebMessageAsString();
                if(command=="ready"){retryPulses=0;delay=2;ready=true;Pulse();return;}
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
                core.NavigationCompleted-=Completed;
                core.WebMessageReceived-=Receive;
            }
            catch{ /* Browser process may already have exited. */ }
        }
    }
}
