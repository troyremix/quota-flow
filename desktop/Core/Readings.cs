using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace QuotaFlow
{
    // The only object sent to the private site. Never serialize provider JSON,
    // account IDs, local paths, messages, error details, or the login session.
    internal sealed class Window
    {
        public string group;
        public string id;
        public int? minutes;
        public double? left;
        public double? amount;
        public long? next;
    }

    internal sealed class Reading
    {
        public string status;
        public Window[] windows = new Window[0];
        public bool? allowed;
        public int? resetCredits;

        public static Reading Error(string code) => new Reading { status = code };
        public static Reading From(IEnumerable<Window> rows)
        {
            var list = rows.Take(25).ToArray();
            if (list.Length < 1 || list.Length > 24) return Error("unavailable");
            return new Reading { status = "ok", windows = list };
        }
    }

    internal static class Readings
    {
        public static JObject Parse(string json)
        {
            using (var input = new StringReader(json))
            using (var reader = new JsonTextReader(input) { DateParseHandling = DateParseHandling.None, MaxDepth = 32 })
                return JObject.Load(reader);
        }

        static double? Number(JToken value, double max)
        {
            if (value == null || (value.Type != JTokenType.Integer && value.Type != JTokenType.Float)) return null;
            double n = (double)value;
            return n >= 0 && n <= max ? (double?)n : null;
        }

        static int? Integer(JToken value, int max)
        {
            double? n = Number(value, max);
            return n.HasValue && n.Value == Math.Truncate(n.Value) ? (int?)n.Value : null;
        }

        static long? Timestamp(JToken token)
        {
            if (token == null) return null;
            long ms;
            if (token.Type == JTokenType.String)
            {
                DateTimeOffset time;
                if (!DateTimeOffset.TryParse((string)token, CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out time)) return null;
                ms = time.ToUnixTimeMilliseconds();
            }
            else
            {
                var n = Number(token, 4102444800000);
                if (!n.HasValue) return null;
                ms = (long)Math.Round(n < 100000000000 ? n.Value * 1000 : n.Value);
            }
            return ms >= 946684800000 && ms <= 4102444800000 ? ms : (long?)null;
        }

        static double Pct(double n) => Math.Round(n, 4, MidpointRounding.AwayFromZero);

        internal static string Diagnostic(string message)
        {
            if(string.IsNullOrWhiteSpace(message))return null;
            var value=message.ToLowerInvariant();
            if(value.Contains("too many requests")||value.Contains("rate limit exceeded")||Regex.IsMatch(value,@"\b429\b"))return "busy";
            if(value.Contains("config.toml")||value.Contains("error loading config")||value.Contains("invalid configuration"))return "config";
            if(value.Contains("api key")||value.Contains("api-key")||value.Contains("api_key")||value.Contains("apikey"))return "account";
            if(value.Contains("permission denied")||value.Contains("access is denied")||value.Contains("forbidden")||Regex.IsMatch(value,@"\b403\b"))return "access";
            if(value.Contains("error sending request")||value.Contains("connect error")||value.Contains("failed to connect")||
               value.Contains("connection refused")||value.Contains("tls handshake")||value.Contains("dns error")||
               value.Contains("certificate verify")||value.Contains("connection reset")||value.Contains("failed to fetch")||
               value.Contains("network is unreachable")||value.Contains("proxy error")||value.Contains("timed out"))return "network";
            if(value.Contains("unknown command")||value.Contains("unknown flag")||value.Contains("unrecognized subcommand")||
                value.Contains("unexpected argument")||value.Contains("unknown option"))return "format";
            if(value.Contains("sign in")||value.Contains("signed in")||value.Contains("log in")||value.Contains("login")||
                value.Contains("unauthorized")||value.Contains("authentication")||value.Contains("unauthenticated")||
                value.Contains("requires auth")||value.Contains("chatgpt account")||value.Contains("not logged")||value.Contains("refresh token")||Regex.IsMatch(value,@"\b401\b"))return "login";
            return null;
        }

        public static Reading Codex(JObject result)
        {
            if (result == null) return Reading.Error("unavailable");
            var rows = new List<Window>();
            var groups = new HashSet<string>();
            int extra = 0;
            var limits = result["rateLimitsByLimitId"] as JObject;
            var sets = new List<KeyValuePair<string,JObject>>();
            if (limits != null)
            {
                foreach (var p in limits.Properties().OrderBy(x => x.Name, StringComparer.Ordinal))
                    if (p.Value is JObject value) sets.Add(new KeyValuePair<string,JObject>(p.Name,value));
            }
            // Older clients return only the historical single-bucket view.
            var primary = result["rateLimits"] as JObject;
            if (primary != null && !sets.Any(x => x.Key == "codex"))
            {
                var id = (string)primary["limitId"] ?? "codex";
                if (!sets.Any(x => x.Key == id)) sets.Insert(0,new KeyValuePair<string,JObject>(id,primary));
            }
            foreach (var pair in sets)
            {
                var name = pair.Key.ToLowerInvariant();
                var group = name == "codex" ? "codex" : name.Contains("spark") ? "spark" : name.Contains("review") ? "review" : "extra" + (++extra);
                if (!groups.Add(group)) continue;
                foreach (var slot in new [] {"primary", "secondary"})
                {
                    var source = pair.Value[slot] as JObject;
                    if (source == null) continue;
                    var used = Number(source["usedPercent"], 100);
                    if (!used.HasValue) continue;
                    var duration = Integer(source["windowDurationMins"],525600);
                    rows.Add(new Window {
                        group = group, id = slot, minutes = duration > 0 ? duration : null,
                        left = Pct(100-used.Value), next = Timestamp(source["resetsAt"])
                    });
                }
            }
            var reading = Reading.From(rows);
            if (result["ordinaryUsageAllowed"]?.Type == JTokenType.Boolean)
                reading.allowed = (bool)result["ordinaryUsageAllowed"];
            var credits = result["rateLimitResetCredits"] as JObject;
            if (credits != null) reading.resetCredits = Integer(credits["availableCount"],1000000);
            return reading;
        }

        static int? Duration(string hint)
        {
            string value = hint.ToLowerInvariant();
            if (value.Contains("weekly") || value.Contains("7d") || value.Contains("week")) return 10080;
            if (value.Contains("daily") || value.Contains("day")) return 1440;
            var match = Regex.Match(value, @"(?:^|[-_ ])([0-9]{1,3})\s*h", RegexOptions.CultureInvariant);
            if (match.Success && int.TryParse(match.Groups[1].Value, out int hours) && hours>0) return hours*60;
            return null;
        }

        public static Reading Antigravity(JObject result)
        {
            if (result == null) return Reading.Error("unavailable");
            var status = ((string)result["status"] ?? "").ToLowerInvariant();
            if (status != "" && status != "success" && status != "ok")
                return Reading.Error(Diagnostic(result["error"]?.ToString())??Diagnostic((string)result["message"])??"failed");
            var cmd = result["command"] as JObject;
            if (cmd != null && (string)cmd["name"] != "usage") return Reading.Error("unavailable");
            var data = (cmd?["data"] as JObject) ?? (result["data"] as JObject) ?? result;
            var groups = data["groups"] as JArray;
            if (groups == null) return Reading.Error("unavailable");
            var rows = new List<Window>();
            int extra = 0;
            foreach (var group in groups.OfType<JObject>())
            {
                var buckets = group["buckets"] as JArray;
                if (buckets == null) continue;
                var name = ((string)group["name"] ?? "").ToLowerInvariant();
                string other = null;
                int position = 0;
                foreach (var bucket in buckets.OfType<JObject>())
                {
                    if (bucket["disabled"]?.Type == JTokenType.Boolean && (bool)bucket["disabled"]) continue;
                    var fraction = Number(bucket["remaining_fraction"] ?? bucket["remainingFraction"],1);
                    var amount = Number(bucket["remaining_amount"] ?? bucket["remainingAmount"],1e15);
                    if (!fraction.HasValue && !amount.HasValue) continue;
                    string key = ((string)bucket["id"] ?? "").ToLowerInvariant();
                    string kind;
                    if (key.StartsWith("3p-") || key.StartsWith("third-party")) kind = "third-party";
                    else if (key.StartsWith("gemini-") || name.Contains("gemini")) kind = "gemini";
                    else if (name.Contains("claude") || name.Contains("gpt") || name.Contains("third-party")) kind = "third-party";
                    else kind = other ?? (other = "extra" + (++extra));
                    var duration = Duration(((string)bucket["window"] ?? "") + " " + key);
                    var id = duration.HasValue ? "m"+duration.Value : "limit"+(++position);
                    if (rows.Any(w=>w.group==kind && w.id==id)) continue;
                    long? next = Timestamp(bucket["reset_time"] ?? bucket["resetTime"]);
                    if (!next.HasValue && Integer(bucket["reset_in_seconds"], 366*86400) is int seconds && seconds>0)
                        next = DateTimeOffset.UtcNow.AddSeconds(seconds).ToUnixTimeMilliseconds();
                    rows.Add(new Window {group=kind,id=id,minutes=duration,
                        left=fraction.HasValue ? (double?)Pct(100*fraction.Value) : null,
                        amount=amount,next=next});
                }
            }
            return Reading.From(rows);
        }
    }
}
