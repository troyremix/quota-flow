using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace QuotaFlow
{
    // Only these allow-listed fields cross the bridge. Titles and previews in
    // the CLI's thread list can contain prompts and must remain on the device.
    internal sealed class ModelItem
    {
        public string id, name;
        public string[] efforts = new string[0];
        public bool primary;
    }
    internal sealed class ModelScan
    {
        public string status="error";
        public ModelItem[] items = new ModelItem[0];
    }
    internal sealed class SessionStamp
    {
        public string key;
        public long at;
    }
    internal sealed class ActivityScan
    {
        public string status="error";
        public SessionStamp[] entries = new SessionStamp[0];
    }
    internal sealed class Discovery
    {
        public ModelScan catalog;
        public ActivityScan activity;
    }

    internal static partial class Collector
    {
        static readonly Regex ModelSlug=new Regex(@"^[a-zA-Z0-9][a-zA-Z0-9._:+-]{0,95}$",RegexOptions.CultureInvariant);
        static readonly Regex Display=new Regex(@"^[\p{L}\p{M}\p{N} ._()':+/\[\]–—-]{1,110}$",RegexOptions.CultureInvariant);
        static readonly Regex Terminal=new Regex(@"\x1b\[[0-9;]*m",RegexOptions.CultureInvariant);
        static readonly Regex Effort=new Regex(@"^(none|minimal|low|medium|high|xhigh|max|extra|very_high|auto|standard)$",RegexOptions.CultureInvariant);
        static ModelItem Item(string id,string name,string[] efforts=null,bool primary=false)
        {
            if(!ModelSlug.IsMatch(id??"")||id.StartsWith("sk-",StringComparison.OrdinalIgnoreCase))throw new FormatException();
            if(String.IsNullOrWhiteSpace(name)||!Display.IsMatch(name))name=id;
            return new ModelItem{id=id,name=name.Trim(),primary=primary,efforts=efforts??new string[0]};
        }
        static ModelScan Complete(List<ModelItem> items)
        {
            if(items.Count<1||items.Count>128||items.Select(x=>x.id).Distinct().Count()!=items.Count)
                return new ModelScan();
            return new ModelScan{status="ok",items=items.ToArray()};
        }
        internal static ModelScan GoogleModels(string lines)
        {
            var items=new List<ModelItem>();
            foreach(var raw in lines.Split('\n'))
            {
                string line=Terminal.Replace(raw,"").Trim();
                if(line==""||line.StartsWith("Fetching available models")||line=="Available models:"||
                    Regex.IsMatch(line,@"^(ID|SLUG|MODEL)\s+(DISPLAY NAME|NAME)$",RegexOptions.IgnoreCase))continue;
                var match=Regex.Match(line,@"^(\S+)([ \t]+)(.+)$");
                // A changed output format must not imply removal of existing models.
                if(!match.Success||!ModelSlug.IsMatch(match.Groups[1].Value)||items.Count>=128||
                   (match.Groups[2].Value==" "&&!Regex.IsMatch(match.Groups[1].Value,@"[-0-9.]"))||
                   Regex.IsMatch(line,@"^(error|warning|please|usage|failed|info|notice|fetching|missing|retry|unable|no|not|sign|run|help)\b",RegexOptions.IgnoreCase))return new ModelScan();
                items.Add(Item(match.Groups[1].Value,match.Groups[3].Value));
            }
            return Complete(items);
        }
        static string Opaque(string device,string source,string id)
        {
            using(var hash=SHA256.Create())
            {
                var input=Encoding.UTF8.GetBytes("QuotaFlow-v2|"+device+"|"+source+"|"+id);
                return BitConverter.ToString(hash.ComputeHash(input),0,16).Replace("-","").ToLowerInvariant();
            }
        }
        static ActivityScan Activity(List<SessionStamp> entries)
        {
            return new ActivityScan{status="ok",entries=entries.OrderByDescending(s=>s.at).GroupBy(s=>s.key)
                .Select(g=>g.First()).Take(80).ToArray()};
        }
        internal static ActivityScan GoogleActivity(string lines,string device)
        {
            var result=new List<SessionStamp>();
            foreach(var raw in lines.Split('\n'))
            {
                // agy conversations list sorts by oldest first; discard everything
                // after STATUS before interpreting the table. Never persist TITLE.
                var match=Regex.Match(Terminal.Replace(raw,""),@"^\s*([a-f0-9-]{36})\s+[\d.,]+\s*\w+\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+(active|idle)\b",RegexOptions.IgnoreCase);
                if(!match.Success||!Guid.TryParse(match.Groups[1].Value,out var id))continue;
                if(!DateTimeOffset.TryParseExact(match.Groups[2].Value,"yyyy-MM-dd HH:mm",CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeLocal,out var date))continue;
                result.Add(new SessionStamp{key=Opaque(device,"agy",id.ToString("N")),at=date.ToUnixTimeMilliseconds()});
            }
            if(result.Count==0&&!lines.Contains("No saved conversations found")&&!lines.Contains("Saved conversations: 0"))return new ActivityScan();
            return Activity(result);
        }
        static async Task<JObject> Ask(Process p,StreamWriter writer,int id,string method,object args)
        {
            await writer.WriteLineAsync(JsonConvert.SerializeObject(new {id,method,@params=args})).ConfigureAwait(false);
            var message=await Response(p,id).ConfigureAwait(false);
            var data=message?["result"] as JObject;
            if(data==null)throw new InvalidDataException();
            return data;
        }
        static async Task CodexDiscovery(Process p,Discovery result,string device)
        {
            var input=new StreamWriter(p.StandardInput.BaseStream,new UTF8Encoding(false),1024,true){AutoFlush=true};
            await Ask(p,input,1,"initialize",new {clientInfo=new {name="quotaflow_sync",title="QuotaFlow Sync",version="2.0.0"}}).ConfigureAwait(false);
            await input.WriteLineAsync("{\"method\":\"initialized\"}").ConfigureAwait(false);
            var auth=await Ask(p,input,2,"account/read",new {refreshToken=false}).ConfigureAwait(false);
            // A signed-out server can return a bundled fallback catalog.
            if(!String.Equals((string)(auth["account"] as JObject)?["type"],"chatgpt",StringComparison.OrdinalIgnoreCase))
            {
                if(result.catalog!=null)result.catalog.status="login";
                return;
            }
            if(result.catalog!=null)
            {
                var items=new List<ModelItem>();
                var cursors=new HashSet<string>();
                string cursor=null;
                for(int page=0;page<10;page++)
                {
                    var reply=await Ask(p,input,3+page,"model/list",new {limit=64,includeHidden=false,cursor}).ConfigureAwait(false);
                    if(!(reply["data"] is JArray list))throw new FormatException();
                    foreach(var token in list)
                    {
                        if(!(token is JObject row))throw new FormatException();
                        if((bool?)row["hidden"]==true)continue;
                        var levels=(row["supportedReasoningEfforts"] as JArray??new JArray()).OfType<JObject>()
                            .Select(v=>(string)v["reasoningEffort"]).Where(v=>v!=null&&Effort.IsMatch(v)).Distinct().Take(12).ToArray();
                        items.Add(Item((string)row["id"]??(string)row["model"],(string)row["displayName"],levels,(bool?)row["isDefault"]==true));
                    }
                    cursor=(string)reply["nextCursor"];
                    if(String.IsNullOrEmpty(cursor)){result.catalog=Complete(items);break;}
                    if(!cursors.Add(cursor)||cursor.Length>8192||items.Count>128)break;
                }
            }
            if(result.activity==null)return;
            var response=await Ask(p,input,20,"thread/list",new {currentAccountOnly=true,limit=80,sortKey="updated_at",
                sourceKinds=new[]{"cli","vscode","appServer","exec"},archived=false}).ConfigureAwait(false);
            if(!(response["data"] is JArray threads))return;
            var entries=new List<SessionStamp>();
            foreach(var thread in threads.OfType<JObject>())
            {
                if(!Guid.TryParse((string)thread["id"],out var id)||thread["updatedAt"]?.Type!=JTokenType.Integer)continue;
                long stamp=(long)thread["updatedAt"];
                if(stamp<946684800||stamp>4102444800L)continue;
                entries.Add(new SessionStamp{key=Opaque(device,"codex",id.ToString("N")),at=stamp*1000});
            }
            result.activity=Activity(entries);
        }

        // Do not start a prompt or a model turn. Limit the extra time taken
        // after the independent usage check, including if a CLI hangs.
        static async Task RunProbe(string path,string arguments,Func<Process,Task> read,int timeout)
        {
            if(String.IsNullOrWhiteSpace(path)||!Path.IsPathRooted(path)||!File.Exists(path))return;
            using(var p=new Process{StartInfo=new ProcessStartInfo{
                FileName=path,Arguments=arguments,WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
                RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=new UTF8Encoding(false),StandardErrorEncoding=new UTF8Encoding(false)
            }})
            {
                p.StartInfo.EnvironmentVariables["NO_COLOR"]="1";
                try
                {
                    if(!p.Start())return;
                    _=ReadDiagnostics(p);
                    var work=read(p);
                    if(await Task.WhenAny(work,Task.Delay(timeout)).ConfigureAwait(false)==work)
                        await work.ConfigureAwait(false);
                    else _=work.ContinueWith(t=>{var ignored=t.Exception;}, TaskContinuationOptions.OnlyOnFaulted);
                }
                catch{ /* Report only the fixed error category. */ }
                finally
                {
                    try{p.StandardInput.Close();}catch{}
                    try{if(!p.WaitForExit(300))p.Kill();}catch{}
                }
            }
        }
        static async Task<string> ReadTable(Process p)
        {
            p.StandardInput.Close();
            var data=new StringBuilder();
            var buffer=new char[8192];
            int n;
            while((n=await p.StandardOutput.ReadAsync(buffer,0,buffer.Length).ConfigureAwait(false))>0)
            {
                if(data.Length+n>4*MaxBytes)throw new InvalidDataException();
                data.Append(buffer,0,n);
            }
            if(!p.WaitForExit(500)||p.ExitCode!=0)throw new InvalidDataException();
            return data.ToString();
        }
        internal static async Task<Discovery> Discover(string path,bool codex,string device,bool models,bool sessions)
        {
            var result=new Discovery{catalog=models?new ModelScan():null,activity=sessions?new ActivityScan():null};
            if(!models&&!sessions)return result;
            if(codex)await RunProbe(path,"app-server --listen stdio://",p=>CodexDiscovery(p,result,device),7500).ConfigureAwait(false);
            else
            {
                var tasks=new List<Task>();
                if(models)tasks.Add(RunProbe(path,"models",async p=>result.catalog=GoogleModels(await ReadTable(p).ConfigureAwait(false)),7500));
                if(sessions)tasks.Add(RunProbe(path,"conversations list --sort age --limit 0",
                    async p=>result.activity=GoogleActivity(await ReadTable(p).ConfigureAwait(false),device),7500));
                await Task.WhenAll(tasks).ConfigureAwait(false);
            }
            return result;
        }
    }
}
