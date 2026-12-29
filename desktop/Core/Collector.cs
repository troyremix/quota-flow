using System;
using System.Diagnostics;
using System.ComponentModel;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace QuotaFlow
{
    internal static partial class Collector
    {
        const int MaxBytes = 1024 * 1024;
        public static async Task<Reading> Read(string path, bool codex, int timeoutMs = 25000)
        {
            if (String.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path) || !File.Exists(path))
                return Reading.Error("missing");
            var start = new ProcessStartInfo {
                FileName = path, Arguments = codex ? "app-server --listen stdio://" : "usage --json",
                WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory,
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = new UTF8Encoding(false), StandardErrorEncoding = new UTF8Encoding(false)
            };
            start.EnvironmentVariables["NO_COLOR"]="1";
            using (var process = new Process {StartInfo = start})
            {
                try
                {
                    if(!process.Start())return Reading.Error("start");
                    var diagnostics=ReadDiagnostics(process);
                    var operation = codex ? Codex(process) : Antigravity(process);
                    if (await Task.WhenAny(operation, Task.Delay(timeoutMs)).ConfigureAwait(false) != operation)
                    {
                        _ = operation.ContinueWith(t => { var ignored=t.Exception; }, TaskContinuationOptions.OnlyOnFaulted);
                        return Reading.Error("timeout");
                    }
                    var result=await operation.ConfigureAwait(false);
                    if(result.status=="failed"||result.status=="unavailable"||result.status=="handshake"||result.status=="response")
                    {
                        try{process.StandardInput.Close();}catch{}
                        if(await Task.WhenAny(diagnostics,Task.Delay(700)).ConfigureAwait(false)==diagnostics)
                        {
                            var status=await diagnostics.ConfigureAwait(false);
                            if(status!=null)return Reading.Error(status);
                        }
                    }
                    return result;
                }
                catch (Win32Exception) { return Reading.Error("start"); }
                catch (UnauthorizedAccessException) { return Reading.Error("start"); }
                catch (IOException) { return Reading.Error(codex?"handshake":"response"); }
                catch (JsonException) { return Reading.Error("format"); }
                catch (Exception) { return Reading.Error("failed"); }
                finally
                {
                    try { process.StandardInput.Close(); } catch {}
                    try { if (!process.WaitForExit(750)) process.Kill(); } catch {}
                }
            }
        }

        // The CLI can fail with empty stdout (e.g. agy before signing in).
        // Keep only a fixed status code, never log or send the original line.
        static async Task<string> ReadDiagnostics(Process p)
        {
            string code=null;
            try
            {
                while(true)
                {
                    var line=await p.StandardError.ReadLineAsync().ConfigureAwait(false);
                    if(line==null)break;
                    if(code==null||code=="network")
                    {
                        var hint=Readings.Diagnostic(line);
                        if(hint!=null)code=hint;
                    }
                }
            }
            catch{}
            return code;
        }

        static async Task<JObject> Response(Process p, int id)
        {
            for (int i=0; i<128; i++)
            {
                var line=await p.StandardOutput.ReadLineAsync().ConfigureAwait(false);
                if (line==null) return null;
                if (line.Length > MaxBytes) throw new JsonException();
                if (!line.TrimStart().StartsWith("{")) continue;
                var message=Readings.Parse(line);
                if (message["id"]?.Type == JTokenType.Integer && (int)message["id"]==id && message["method"]==null)
                    return message;
            }
            return null;
        }

        static async Task<Reading> Codex(Process p)
        {
            // The official app-server protocol only. Never start a thread or a model turn.
            // Explicit BOM-free UTF-8 avoids using the user's Windows console code page.
            var input = new StreamWriter(p.StandardInput.BaseStream,new UTF8Encoding(false),1024,true);
            input.AutoFlush = true;
            await input.WriteLineAsync("{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"quotaflow_sync\",\"title\":\"QuotaFlow Sync\",\"version\":\"2.0.0\"}}}").ConfigureAwait(false);
            var init = await Response(p,1).ConfigureAwait(false);
            if (init?["result"] == null) return Reading.Error(Readings.Diagnostic((string)init?["error"]?["message"])??"handshake");
            await input.WriteLineAsync("{\"method\":\"initialized\"}").ConfigureAwait(false);
            await input.WriteLineAsync("{\"id\":2,\"method\":\"account/rateLimits/read\",\"params\":{\"excludeResetCreditDetails\":true}}").ConfigureAwait(false);
            var response=await Response(p,2).ConfigureAwait(false);
            if (response?["error"] is JObject error)
            {
                return Reading.Error(Readings.Diagnostic((string)error["message"])??"response");
            }
            if(response?["result"]==null)return Reading.Error("response");
            return Readings.Codex(response["result"] as JObject);
        }

        static async Task<Reading> Antigravity(Process p)
        {
            p.StandardInput.Close();
            var text = new StringBuilder();
            while (true)
            {
                var line=await p.StandardOutput.ReadLineAsync().ConfigureAwait(false);
                if (line==null) break;
                if (text.Length+line.Length>MaxBytes) return Reading.Error("format");
                if (text.Length==0 && !line.TrimStart().StartsWith("{"))continue;
                text.AppendLine(line);
            }
            if (text.Length==0) return Reading.Error("response");
            return Readings.Antigravity(Readings.Parse(text.ToString()));
        }
    }
}
