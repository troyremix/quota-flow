using QuotaFlow;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using System;
using System.Linq;
using System.Threading.Tasks;

internal class Program
{
    static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception("Failed: " + message);
        Console.WriteLine("OK " + message);
    }

    static async Task<int> Main(string[] args)
    {
        // The test executable can stand in for the two official processes.
        // Exercise the real redirected pipes, request sequence and timeout.
        if(args.SequenceEqual(new[]{"app-server","--listen","stdio://"}))
        {
            if((string)JObject.Parse(Console.ReadLine()!)["method"]!="initialize")return 10;
            Console.WriteLine("""{"id":1,"result":{"userAgent":"test"}}""");
            if((string)JObject.Parse(Console.ReadLine()!)["method"]!="initialized")return 11;
            var call=(string)JObject.Parse(Console.ReadLine()!)["method"];
            if(call=="account/read")
            {
                if(Environment.GetEnvironmentVariable("QF_TEST_OFFLINE")=="1"){
                    Console.WriteLine("""{"id":2,"result":{"account":null}}""");return 0;}
                Console.WriteLine("""{"id":2,"result":{"account":{"type":"chatgpt","email":"private@example.org"}}}""");
                var request=JObject.Parse(Console.ReadLine()!);
                if((string)request["method"]!="model/list"||(bool)request["params"]!["includeHidden"]!)return 13;
                Console.WriteLine("""{"id":3,"result":{"data":[{"id":"model-1","displayName":"Model 1","description":"secret","supportedReasoningEfforts":[{"reasoningEffort":"medium"}]},{"id":"hidden","hidden":true}],"nextCursor":"next"}}""");
                var next=JObject.Parse(Console.ReadLine()!);
                if((string)next["params"]!["cursor"]!="next")return 14;
                Console.WriteLine("""{"id":4,"result":{"data":[{"id":"model-2","displayName":"Model 2","isDefault":true}],"nextCursor":null}}""");
                string line=Console.ReadLine();
                if(line==null)return 0;
                var recent=JObject.Parse(line);
                if((string)recent["method"]!="thread/list"||(bool)recent["params"]!["currentAccountOnly"]! !=true)return 15;
                Console.WriteLine("""{"id":20,"result":{"data":[{"id":"3c587aa5-f234-4b1e-9d04-3a1f8c2b9e41","preview":"secret","cwd":"private path","updatedAt":1744000000}]}}""");
                return 0;
            }
            if(call!="account/rateLimits/read")return 12;
            Console.WriteLine("""{"method":"irrelevant","params":{}}""");
            Console.WriteLine("""{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":31,"windowDurationMins":300,"resetsAt":1900000000}}}}""");
            return 0;
        }
        if(args.SequenceEqual(new[]{"models"}))
        {
            Console.WriteLine("Fetching available models...");
            Console.WriteLine("gemini-pro-high     Gemini Pro (High)");
            Console.WriteLine("gemini-pro-low      Gemini Pro (Low)");
            Console.WriteLine("gemini-pro-orchestrator    Orchestrator (Carbon)");
            return 0;
        }
        if(args.SequenceEqual(new[]{"conversations","list","--sort","age","--limit","0"}))
        {
            Console.WriteLine("ID   SIZE     MODIFIED         STATUS  TITLE");
            Console.WriteLine("3c587aa5-f234-4b1e-9d04-3a1f8c2b9e41  81.3 MB  2026-11-20 14:30  idle    secret title");
            return 0;
        }
        if(args.SequenceEqual(new[]{"usage","--json"}))
        {
            if(Environment.GetEnvironmentVariable("QF_TEST_AGY_SIGNED_OUT")=="test")
            {
                Console.Error.WriteLine("Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.");
                return 1;
            }
            Console.Error.WriteLine("status not intended for quota output");
            Console.WriteLine("""{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"gemini-5h","remaining_fraction":0.47,"reset_time":"2030-01-01T00:00:00Z"}]}]}}}""");
            return 0;
        }
        if(args.Length==2 && args[0]=="--test-repair")
        {
            var token=System.Threading.CancellationToken.None;
            foreach(bool codex in new[]{true,false})
            {
                var path=await OfficialTools.Install(args[1],codex,null,token);
                Check(OfficialTools.Verified(path,codex),"Verified official "+(codex?"Codex":"Antigravity")+" Windows binary");
                Check(await OfficialTools.Install(args[1],codex,null,token)==path,"Verified copy can be reused without another download");
            }
            return 0;
        }
        if(args.Length==2 && args[0]=="--verify-agy")
        {
            var catalog=await Collector.Discover(args[1],false,"test",true,false);
            Check(catalog.catalog.status!="ok"&&catalog.catalog.items.Length==0,"Signed-out Antigravity does not report available models");
            var agy=await Collector.Read(args[1],false);
            Check(agy.status=="login"&&agy.windows.Length==0,"Official Antigravity CLI requires login in an empty Windows profile ("+agy.status+")");
            return 0;
        }
        if(args.Length==2 && args[0]=="--verify-codex-npm")
        {
            var path=Location.NpmAt(args[1]);
            Check(path!=null,"Found the official Windows CLI inside the installed npm package");
            using var process=System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(path!,"--version"){
                CreateNoWindow=true,UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardError=true
            });
            Check(process!=null&&process.WaitForExit(12000)&&process.ExitCode==0&&
                process.StandardOutput.ReadToEnd().Contains("codex"),"Installed Codex binary starts and reports its version");
            var catalog=await Collector.Discover(path,true,"test",true,false);
            Check(catalog.catalog.status=="login"&&catalog.catalog.items.Length==0,"Official Codex account/read rejects signed-out fallback catalogs");
            var installed=await Collector.Read(path,true);
            Check(installed.status=="login"&&installed.windows.Length==0,"Official Codex app-server requires login in an empty Windows profile ("+installed.status+")");
            return 0;
        }
        if(args.Length==2 && (args[0]=="--probe-codex"||args[0]=="--probe-agy"))
        {
            var result=await Collector.Read(args[1],args[0]=="--probe-codex");
            Console.WriteLine("Official CLI status: {0}, windows: {1}, reset times: {2}", result.status,result.windows.Length,result.windows.Count(r=>r.next.HasValue));
            return result.status=="ok"?0:2;
        }
        Check(OfficialTools.Trusted(new Uri(OfficialTools.CodexUrl),true)&&OfficialTools.Trusted(new Uri(OfficialTools.GoogleUrl),false),"Fixed upstream installers");
        Check(!OfficialTools.Trusted(new Uri("https://release-assets.githubusercontent.com.example.net/foo"),true)&&
           !OfficialTools.Trusted(new Uri("http://objects.githubusercontent.com/foo"),true)&&
           !OfficialTools.Trusted(new Uri("https://storage.googleapis.com/elsewhere"),false),"Reject unrelated download destinations");
        Check(Readings.Diagnostic("error sending request to backend")=="network","Connection failure");
        Check(Readings.Diagnostic("Access is denied")=="access","Access denied");
        Check(Readings.Diagnostic("invalid configuration in config.toml")=="config","Configuration failure");
        Check(Readings.Diagnostic("Signed in using an API key")=="account","Account login type");
        Check(Readings.Diagnostic("429 too many requests")=="busy","Throttling category");
        Check(Readings.Diagnostic("error: 40122 at 42991") == null,"No HTTP status inferred from incidental numbers");
        var response=Readings.Codex(Readings.Parse("""
        {"accountId":"private-id","ordinaryUsageAllowed":false,"rateLimitResetCredits":{"availableCount":3,"credits":[{"id":"private-id"}]},
         "rateLimits":{"primary":{"usedPercent":90}},"rateLimitsByLimitId":{
          "codex":{"primary":{"usedPercent":18,"windowDurationMins":300,"resetsAt":1900000000},
            "secondary":{"usedPercent":37,"windowDurationMins":10080,"resetsAt":1901000000}},
          "codex_other_spark":{"primary":{"usedPercent":100,"windowDurationMins":300,"resetsAt":null}}}}
        """));
        Check(response.windows.Length==3&&response.windows[0].left==82&&response.windows[0].next==1900000000000L,"Codex multi-limit and Unix seconds");
        Check(response.windows[2].group=="spark"&&response.windows[2].left==0&&!response.windows[2].next.HasValue,"Codex exhausted and unknown reset");
        Check(response.allowed==false&&response.resetCredits==3&&!JsonConvert.SerializeObject(response).Contains("private-id"),"No account or credit identifiers");
        var legacy=Readings.Codex(Readings.Parse("""{"rateLimits":{"primary":{"usedPercent":0},"secondary":null}}"""));
        Check(legacy.windows.Single().left==100,"Codex legacy and exact zero");
        var google=Readings.Antigravity(Readings.Parse("""
        {"status":"SUCCESS","command":{"name":"usage","data":{"groups":[
          {"name":"Gemini Models","buckets":[
            {"id":"gemini-weekly","window":"weekly","remaining_fraction":0.9997,"reset_time":"2030-01-01T00:00:00Z"},
            {"id":"gemini-5h","window":"5h","remaining_fraction":0.0,"reset_time":"2030-01-01T01:00:00+01:00"}]},
          {"name":"Claude and GPT models","buckets":[
            {"id":"3p-weekly","window":"weekly","remaining_fraction":1},
            {"id":"3p-5h","window":"5h","remaining_fraction":0.5}]}]}}}
        """));
        Check(google.windows.Length==4&&google.windows[0].minutes==10080&&google.windows[1].minutes==300,"Antigravity model groups");
        Check(google.windows[0].next==1893456000000&&google.windows[1].next==google.windows[0].next,"ISO timestamps use explicit offset");
        Check(google.windows[0].left==99.97&&google.windows[1].left==0&&google.windows[3].left==50,"Fractions are remaining, not spent");
        Check(google.windows[2].group=="third-party"&&google.windows[2].next==null,"Separate third-party allowance");
        var units=Readings.Antigravity(Readings.Parse("""
        {"groups":[{"name":"Private custom group","buckets":[
          {"remaining_amount":0},{"remaining_amount":8},{"disabled":true,"remaining_fraction":0.42},
          {"remaining_fraction":7.9},{"remaining_fraction":-0.01},{"reset_time":"2030-01-01T00:00:00Z"}]}]}
        """));
        Check(units.windows.Length==2&&units.windows[0].amount==0&&units.windows[1].amount==8&&units.windows[0].left==null,"No guessed percentage or disabled limits");
        Check(!JsonConvert.SerializeObject(units).Contains("Private"),"Extra model group names are not relayed");
        Check(Readings.Antigravity(Readings.Parse("""{"status":"SUCCESS","usage":{"total_tokens":93}}""")).status=="unavailable","Ignore unrelated token totals");
        Check(Readings.Codex(Readings.Parse("""{"rateLimits":{"primary":{"usedPercent":109}}}""")).status=="unavailable","Reject out-of-range percentages");
        Check((await Collector.Read(null,true)).status=="missing","A missing CLI cannot report zero usage");
        Check(Location.Validate("https://example.chatgpt.site/desktop")==null&&Location.Validate("http://localhost/")==null,"Private site pin rejects foreign destinations");
        var sampleRoot=System.IO.Directory.CreateTempSubdirectory("qf-npm-");
        try
        {
            foreach(var item in new[]{("x86_64-pc-windows-msvc","bin","x64"),("x86_64-pc-windows-msvc","codex","x64"),("aarch64-pc-windows-msvc","bin","arm64")})
            {
                var folder=System.IO.Path.Combine(sampleRoot.FullName,"node_modules","@openai","codex","node_modules","@openai","codex-win32-"+item.Item3,"vendor",item.Item1,item.Item2);
                System.IO.Directory.CreateDirectory(folder);
                var binary=System.IO.Path.Combine(folder,"codex.exe");
                System.IO.File.WriteAllText(binary,"test fixture");
                Check(Location.NpmAt(sampleRoot.FullName)==binary,"Find npm "+item.Item3+" "+item.Item2+" layout");
                System.IO.File.Delete(binary);
            }
        }
        finally{sampleRoot.Delete(true);}
        if(System.IO.Path.GetFileNameWithoutExtension(Environment.ProcessPath)=="QuotaFlowTests")
        {
            string device=new string('d',32);
            var cd=await Collector.Discover(Environment.ProcessPath,true,device,true,true);
            var ag=await Collector.Discover(Environment.ProcessPath,false,device,true,true);
            Check(cd.catalog.items.Length==2&&cd.catalog.items[0].efforts.Single()=="medium"&&cd.catalog.items[1].primary,"Codex account verification, hidden models, pagination and effort levels");
            Check(ag.catalog.items.Length==3&&ag.catalog.items[2].name=="Orchestrator (Carbon)","Antigravity model list preserves non-effort variants");
            Check(ag.activity.entries.Length==1&&cd.activity.entries.Single().at==1744000000000L&&ag.activity.entries[0].key!=cd.activity.entries[0].key,"Pseudonymous metadata and provider separation");
            var sanitized=JsonConvert.SerializeObject(new[]{cd,ag});
            Check(!new[]{"secret","3c587aa5","example.org","private","hidden"}.Any(sanitized.Contains),"No account data, previews, titles, paths or raw session IDs");
            var quiet=await Collector.Discover(Environment.ProcessPath,true,device,true,false);
            Check(quiet.activity==null&&quiet.catalog.items.Length==2,"No thread request when activity is off");
            Check(Collector.GoogleModels("test-1   Test\nWarning: not logged in").status=="error","Partial output is not a complete model list");
            Check(Collector.GoogleModels("No available models").status=="error"&&Collector.GoogleModels("Unexpected output").status=="error","Do not upload CLI notices as model names");
            Check(Collector.GoogleModels("sample-abc\tSample ABC\nfuture-2 Future 2").status=="ok","Tab-aligned columns and longest model slug");
            Check(Collector.GoogleModels("one    One\none     Name").status=="error","Reject duplicate model IDs");
            Environment.SetEnvironmentVariable("QF_TEST_OFFLINE","1");
            var offline=await Collector.Discover(Environment.ProcessPath,true,device,true,false);
            Environment.SetEnvironmentVariable("QF_TEST_OFFLINE",null);
            Check(offline.catalog.status=="login"&&offline.catalog.items.Length==0,"Never display signed-out fallback models");
            var a=Collector.Read(Environment.ProcessPath,true,8000);
            var b=Collector.Read(Environment.ProcessPath,false,8000);
            await Task.WhenAll(a,b);
            Check(a.Result.windows.Single().left==69,"Codex stdio request sequence");
            Check(b.Result.windows.Single().left==47,"Antigravity usage command, ignore diagnostics");
            Environment.SetEnvironmentVariable("QF_TEST_AGY_SIGNED_OUT","test");
            try
            {
                var noAuth=await Collector.Read(Environment.ProcessPath,false,8000);
                Check(noAuth.status=="login"&&noAuth.windows.Length==0,"A signed out Antigravity CLI returns only stderr");
                Check(!JsonConvert.SerializeObject(noAuth).Contains("sign in"),"Diagnostics stay local");
            }
            finally{Environment.SetEnvironmentVariable("QF_TEST_AGY_SIGNED_OUT",null);}
            Check(Readings.Diagnostic("Error: unknown command usage")=="format","Old CLI diagnostic");
            Check(Readings.Diagnostic("429 too many requests")=="busy","Back-end throttling diagnostic");
        }
        return 0;
    }
}
