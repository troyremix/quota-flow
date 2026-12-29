using System;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;

namespace QuotaFlow
{
    // Optional system-browser sign-in fallback. Only a pinned browser origin
    // with the current app launch's nonce can request a sample on loopback.
    internal sealed class LocalBridge : IDisposable
    {
        readonly HttpListener listener = new HttpListener();
        readonly string nonce = Guid.NewGuid().ToString("N");
        readonly string origin,device;
        readonly Func<Task<object>> collect;
        readonly int port;
        int refresh;
        public void RequestRefresh(){System.Threading.Interlocked.Exchange(ref refresh,1);}
        public string Address => origin+"/desktop#"+port+"."+nonce;

        public LocalBridge(string origin, string device, Func<Task<object>> collect)
        {
            this.origin=origin;this.device=device;this.collect=collect;
            var probe=new TcpListener(IPAddress.Loopback,0);
            probe.Start();
            port=((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            listener.Prefixes.Add("http://127.0.0.1:"+port+"/");
            listener.Start();
            _=Serve();
        }

        async Task Serve()
        {
            while(listener.IsListening)
            {
                HttpListenerContext ctx;
                try {ctx=await listener.GetContextAsync().ConfigureAwait(false);}
                catch {break;}
                _=Respond(ctx);
            }
        }

        async Task Respond(HttpListenerContext ctx)
        {
            var req=ctx.Request;
            var res=ctx.Response;
            try
            {
                var path=req.Url.AbsolutePath;
                if(req.Headers["Origin"]!=origin || !IPAddress.IsLoopback(req.RemoteEndPoint.Address)
                    ||req.Url.Authority!="127.0.0.1:"+port || (path!="/hello" && path!="/collect"))
                {res.StatusCode=403;return;}
                res.Headers["Access-Control-Allow-Origin"]=origin;
                res.Headers["Access-Control-Allow-Methods"]="GET, OPTIONS";
                res.Headers["Access-Control-Allow-Headers"]="X-QuotaFlow-Local";
                res.Headers["Access-Control-Allow-Private-Network"]="true";
                res.Headers["Cache-Control"]="no-store";
                if(req.HttpMethod=="OPTIONS"){res.StatusCode=204;return;}
                if(req.HttpMethod!="GET"||req.Headers["X-QuotaFlow-Local"]!=nonce)
                {res.StatusCode=403;return;}
                object msg=path=="/hello" ? new {type="tick",device,force=System.Threading.Interlocked.Exchange(ref refresh,0)==1} : await collect().ConfigureAwait(false);
                if(msg==null){res.StatusCode=429;return;}
                byte[] bytes=Encoding.UTF8.GetBytes(JsonConvert.SerializeObject(msg));
                res.ContentType="application/json;charset=utf-8";
                res.ContentLength64=bytes.Length;
                await res.OutputStream.WriteAsync(bytes,0,bytes.Length).ConfigureAwait(false);
            }
            catch{try {res.StatusCode=500;}catch{}}
            finally{try {res.Close();}catch{}}
        }
        public void Dispose(){listener.Close();}
    }
}
