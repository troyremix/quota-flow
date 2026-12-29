using System;
using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace QuotaFlow
{
    // The user explicitly requests a repair in the native window. Never take
    // a command, URL, hash, or target path from the web page or the feed.
    internal static class OfficialTools
    {
        internal const string CodexUrl="https://github.com/openai/codex/releases/download/rust-v0.180.0/codex-x86_64-pc-windows-msvc.exe.zip";
        internal const string GoogleUrl="https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.5-6320729260687360/windows-x64/cli_windows_x64.exe";
        const string ArchiveHash="d2255d6a79415c27b146af88255f6ea66844340f9d225bc1dda47be851fcf271";
        const string BinaryHash="1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2";
        const string GoogleHash="4d119ea447aa8a49693c73126df61e3b33bd99b55c0535f745818f50e9e956ea3e2d9e2f730e9194c25a78892401715ba82d3c52bf13b13f9a0a341fc67e7eb3";
        internal static string Root => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"QuotaFlowSync","Tools");
        internal static string Target(string root,bool codex)=>Path.Combine(root,codex?"codex-0.180.0":"agy-1.6.5",codex?"codex.exe":"agy.exe");

        internal static bool Verified(string file,bool codex,bool archive=false)
        {
            if(!File.Exists(file))return false;
            using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read))
            using(HashAlgorithm hash=codex?(HashAlgorithm)SHA256.Create():SHA512.Create())
            {
                var got=BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","");
                return String.Equals(got,codex?(archive?ArchiveHash:BinaryHash):GoogleHash,StringComparison.OrdinalIgnoreCase);
            }
        }
        internal static string Existing(bool codex)
        {
            var path=Target(Root,codex);
            try{return Verified(path,codex)?path:null;}catch{return null;}
        }
        internal static bool Trusted(Uri uri,bool codex)
        {
            if(uri==null||!uri.IsAbsoluteUri||uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!="")return false;
            if(!codex)return uri.AbsoluteUri==GoogleUrl;
            return uri.AbsoluteUri==CodexUrl||uri.Host=="release-assets.githubusercontent.com"||uri.Host=="objects.githubusercontent.com";
        }
        static async Task Download(string file,bool codex,IProgress<string> progress,CancellationToken cancel)
        {
            var uri=new Uri(codex?CodexUrl:GoogleUrl);
            long expected=codex?207801519:334714944;
            using(var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}))
            {
                http.Timeout=TimeSpan.FromMinutes(3);
                http.DefaultRequestHeaders.UserAgent.ParseAdd("QuotaFlowSync/1.1");
                for(int attempt=0;attempt<4;attempt++)
                {
                    if(!Trusted(uri,codex))throw new InvalidDataException();
                    using(var response=await http.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead,cancel).ConfigureAwait(false))
                    {
                        if((int)response.StatusCode>=300&&(int)response.StatusCode<400)
                        {uri=response.Headers.Location;continue;}
                        response.EnsureSuccessStatusCode();
                        var length=response.Content.Headers.ContentLength;
                        if(length.HasValue&&length.Value!=expected)throw new InvalidDataException();
                        using(var input=await response.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None,81920,true))
                        using(cancel.Register(()=>input.Dispose()))
                        {
                            byte[] bytes=new byte[81920];
                            long received=0;
                            int shown=-1,n;
                            while((n=await input.ReadAsync(bytes,0,bytes.Length,cancel).ConfigureAwait(false))>0)
                            {
                                received+=n;
                                if(received>expected)throw new InvalidDataException();
                                await output.WriteAsync(bytes,0,n,cancel).ConfigureAwait(false);
                                int pct=(int)(received*100/expected);
                                if(pct!=shown){shown=pct;progress?.Report("正在从官方来源下载  "+pct+"%");}
                            }
                            if(received!=expected)throw new InvalidDataException();
                            return;
                        }
                    }
                }
                throw new HttpRequestException();
            }
        }

        internal static void UnpackCodex(string zip,string output)
        {
            if(!Verified(zip,true,true))throw new InvalidDataException();
            using(var stream=File.OpenRead(zip))
            using(var archive=new ZipArchive(stream,ZipArchiveMode.Read))
            {
                var entry=archive.GetEntry("codex-x86_64-pc-windows-msvc.exe");
                if(entry==null||entry.Length!=412357936)throw new InvalidDataException();
                using(var input=entry.Open())
                using(var dest=new FileStream(output,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                    input.CopyTo(dest);
            }
        }
        internal static async Task<string> Install(string root,bool codex,IProgress<string> progress,CancellationToken token)
        {
            var target=Target(root,codex);
            var folder=Path.GetDirectoryName(target);
            Directory.CreateDirectory(folder);
            if(Verified(target,codex))return target;
            var name=Path.Combine(folder,Guid.NewGuid().ToString("N"));
            var binary=name+".part";
            var download=codex?name+".zip":binary;
            using(var timeout=CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                timeout.CancelAfter(TimeSpan.FromMinutes(15));
                try
                {
                    progress?.Report("正在连接官方来源…");
                    await Download(download,codex,progress,timeout.Token).ConfigureAwait(false);
                    progress?.Report("正在校验官方文件…");
                    timeout.Token.ThrowIfCancellationRequested();
                    if(codex)UnpackCodex(download,binary);
                    if(!Verified(binary,codex))throw new InvalidDataException();
                    timeout.Token.ThrowIfCancellationRequested();
                    // Only the app's private, versioned copy is ever replaced.
                    if(File.Exists(target))File.Replace(binary,target,null);
                    else File.Move(binary,target);
                    return target;
                }
                finally
                {
                    try{File.Delete(download);}catch{}
                    try{if(codex)File.Delete(binary);}catch{}
                }
            }
        }
    }
}
