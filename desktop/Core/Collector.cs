using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace QuotaFlow
{
    internal static class Collector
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
                StandardOutputEncoding = new UTF8Encoding(false)
            };
            start.EnvironmentVariables["NO_COLOR"]="1";
            using (var process = new Process {StartInfo = start})
            {
                try
                {
                    process.Start();
                    process.ErrorDataReceived += (_,e) => { }; // Drain without storing CLI diagnostics.
                    process.BeginErrorReadLine();
                    var operation = codex ? Codex(process) : Antigravity(process);
                    if (await Task.WhenAny(operation, Task.Delay(timeoutMs)).ConfigureAwait(false) != operation)
                    {
                        _ = operation.ContinueWith(t => { var ignored=t.Exception; }, TaskContinuationOptions.OnlyOnFaulted);
                        return Reading.Error("timeout");
                    }
                    return await operation.ConfigureAwait(false);
                }
                catch (JsonException) { return Reading.Error("format"); }
                catch (Exception) { return Reading.Error("failed"); }
                finally
                {
                    try { process.StandardInput.Close(); } catch {}
                    try { if (!process.WaitForExit(750)) process.Kill(); } catch {}
                }
            }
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
            var input = p.StandardInput;
            input.AutoFlush = true;
            await input.WriteLineAsync("{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"quotaflow_sync\",\"title\":\"QuotaFlow Sync\",\"version\":\"1.0.0\"}}}").ConfigureAwait(false);
            var init = await Response(p,1).ConfigureAwait(false);
            if (init?["result"] == null) return Reading.Error("failed");
            await input.WriteLineAsync("{\"method\":\"initialized\"}").ConfigureAwait(false);
            await input.WriteLineAsync("{\"id\":2,\"method\":\"account/rateLimits/read\",\"params\":{\"excludeResetCreditDetails\":true}}").ConfigureAwait(false);
            var response=await Response(p,2).ConfigureAwait(false);
            if (response?["error"] is JObject error)
            {
                var msg=((string)error["message"]??"").ToLowerInvariant();
                if (msg.Contains("auth") || msg.Contains("login") || msg.Contains("sign in") || msg.Contains("chatgpt account") || msg.Contains("401"))
                    return Reading.Error("login");
                return Reading.Error(msg.Contains("429")?"busy":"failed");
            }
            return Readings.Codex(response?["result"] as JObject);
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
            if (text.Length==0) return Reading.Error("failed");
            return Readings.Antigravity(Readings.Parse(text.ToString()));
        }
    }
}
