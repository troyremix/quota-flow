using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace QuotaFlow
{
    internal static class Location
    {
        // Pin this build to its private Site. The Site address and login
        // session are not distributed in the public download.
        const string OriginFingerprint="64a589c95ede7144d5ffe426b7bf29ac44043c96e286c7fbc5846de280dd392c";
        public static string Validate(string address)
        {
            if(!Uri.TryCreate(address?.Trim(),UriKind.Absolute,out var url) ||
                url.Scheme!="https" || !url.IsDefaultPort || !String.IsNullOrEmpty(url.UserInfo) ||
                !url.Host.EndsWith(".chatgpt.site",StringComparison.OrdinalIgnoreCase))return null;
            var origin=url.GetLeftPart(UriPartial.Authority).ToLowerInvariant();
            using (var hash=SHA256.Create())
            {
                var digest=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(origin))).Replace("-","").ToLowerInvariant();
                return digest==OriginFingerprint ? origin : null;
            }
        }

        static string AppxFolder()
        {
            try
            {
                var exe=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
                using(var p=Process.Start(new ProcessStartInfo(exe,
                    "-NoProfile -NonInteractive -Command \"(Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1).InstallLocation\""){
                    CreateNoWindow=true, UseShellExecute=false, RedirectStandardOutput=true, RedirectStandardError=true
                })){
                    if(!p.WaitForExit(6000)){p.Kill();return null;}
                    string root=p.StandardOutput.ReadToEnd().Trim();
                    if(Path.IsPathRooted(root)&&Directory.Exists(root))return root;
                }
            }catch{}
            return null;
        }

        static string Find(string folder, string name)
        {
            if(String.IsNullOrWhiteSpace(folder)|| !Path.IsPathRooted(folder)||folder.StartsWith(@"\\"))return null;
            string path=Path.Combine(folder,name);
            return File.Exists(path)?path:null;
        }

        internal static string NpmAt(string root)
        {
            if(string.IsNullOrWhiteSpace(root)||!Path.IsPathRooted(root)||root.StartsWith(@"\\"))return null;
            foreach(var target in new[]{new {arch="x64",vendor="x86_64-pc-windows-msvc"},new {arch="arm64",vendor="aarch64-pc-windows-msvc"}})
            {
                var package="codex-win32-"+target.arch;
                var outer=Path.Combine(root,"node_modules","@openai");
                var inner=Path.Combine(outer,"codex","node_modules","@openai");
                foreach(var folder in new[]{Path.Combine(inner,package),Path.Combine(outer,package),Path.Combine(outer,"codex")})
                {
                    var vendor=Path.Combine(folder,"vendor",target.vendor);
                    // Current npm builds use bin/. Older packages use codex/.
                    var executable=Find(Path.Combine(vendor,"bin"),"codex.exe")??Find(Path.Combine(vendor,"codex"),"codex.exe");
                    if(executable!=null)return executable;
                }
            }
            return null;
        }

        public static string Resolve(bool codex)
        {
            var portable=OfficialTools.Existing(codex);
            if(portable!=null)return portable;
            string home=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string roaming=Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string exe=codex?"codex.exe":"agy.exe";
            string[] common=codex?new[]{
                Path.Combine(home,@".codex\bin"),
                Path.Combine(local,@"Microsoft\WinGet\Links"),
                Path.Combine(local,@"Programs\Codex\resources\bin"),
                Path.Combine(local,@"Programs\Codex\resources"),
                Path.Combine(local,@"OpenAI\Codex\resources"),
                Path.Combine(home,@".local\bin")
            } : new[]{
                Path.Combine(local,@"agy\bin"),Path.Combine(home,@".gemini\antigravity-cli\bin"),Path.Combine(home,@".local\bin"),
                Path.Combine(local,@"Programs\Antigravity\bin"),Path.Combine(local,@"Programs\Antigravity\resources\bin"),
                Path.Combine(home,@".antigravity\bin"),Path.Combine(local,@"Programs\Antigravity\resources\app\bin")
            };
            var folders=common.Concat((Environment.GetEnvironmentVariable("PATH")??"").Split(';')).Concat(new[]{Path.Combine(roaming,"npm")});
            foreach(var raw in folders.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                try
                {
                    var dir=raw.Trim().Trim('"');
                    if (String.IsNullOrWhiteSpace(dir) || !Path.IsPathRooted(dir) || dir.StartsWith(@"\\"))continue;
                    // A Store execution alias may open the full GUI. Resolve the
                    // package's bundled CLI below instead of running the alias.
                    if(codex && string.Equals(dir.TrimEnd('\\'),Path.Combine(local,@"Microsoft\WindowsApps"),StringComparison.OrdinalIgnoreCase))continue;
                    var path=Find(dir,exe);
                    if(path!=null)
                    {
                        // A GUI executable is not the app-server binary.
                        if(codex && File.Exists(Path.Combine(dir,@"resources\app.asar")))
                        {
                            var embedded=Find(Path.Combine(dir,"resources"),exe);
                            if(embedded!=null)return embedded;
                            continue;
                        }
                        return path;
                    }
                    if(!codex)continue;
                    // npm wraps a platform-native binary; run it directly rather than invoking a shell.
                    var cli=NpmAt(dir);
                    if(cli!=null)return cli;
                    if(string.Equals(Path.GetFileName(dir),".bin",StringComparison.OrdinalIgnoreCase))
                    {
                        var prefix=Directory.GetParent(dir)?.Parent?.FullName;
                        var localPackage=NpmAt(prefix);
                        if(localPackage!=null)return localPackage;
                    }
                }catch{}
            }
            if(codex)
            {
                var installed=AppxFolder();
                if(installed!=null)
                    return Find(Path.Combine(installed,@"app\resources"),exe)??Find(Path.Combine(installed,"resources"),exe);
            }
            return null;
        }
    }
}
