using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace QuotaFlow.Setup
{
    // A normal per-user install of the very same ZIP published in this release.
    // No remote install commands and no elevated process.
    internal static class Program
    {
        const string Title="QuotaFlow  ·  安装与修复";
        const string MutexName=@"Local\QuotaFlowSync-3EC6C339";
        static string Extract(string folder)
        {
            Directory.CreateDirectory(folder);
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("QuotaFlow-Windows.zip"))
            using(var zip=new ZipArchive(stream,ZipArchiveMode.Read))
            {
                foreach(var item in zip.Entries)
                {
                    if(item.Name=="")continue;
                    var path=Path.GetFullPath(Path.Combine(folder,item.FullName));
                    if(!path.StartsWith(folder+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||
                        item.FullName.Contains(":")||item.Length>5000000)throw new InvalidDataException();
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using(var input=item.Open())
                    using(var dest=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                        input.CopyTo(dest);
                }
            }
            foreach(var file in new[]{"QuotaFlowSync.exe","Newtonsoft.Json.dll","Microsoft.Web.WebView2.Core.dll","WebView2Loader.dll"})
                if(!File.Exists(Path.Combine(folder,file)))throw new InvalidDataException();
            return Path.Combine(folder,"QuotaFlowSync.exe");
        }

        static void Link(string exe)
        {
            // Only migrate an existing opt-in. New installs stay manual.
            try
            {
                using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run",true))
                {
                    var old=key?.GetValue("QuotaFlowSync") as string;
                    if(old!=null&&old.EndsWith("\\QuotaFlowSync.exe\" --tray",StringComparison.OrdinalIgnoreCase))
                        key.SetValue("QuotaFlowSync","\""+exe+"\" --tray");
                }
            }catch{}
            try
            {
                dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                dynamic shortcut=shell.CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"QuotaFlow.lnk"));
                shortcut.TargetPath=exe;
                shortcut.WorkingDirectory=Path.GetDirectoryName(exe);
                shortcut.Description="QuotaFlow · Windows 同步助手";
                shortcut.Save();
            }catch{}
        }
        [STAThread]
        static int Main(string[] args)
        {
            var test=args.Length==1&&args[0]=="--self-test";
            try
            {
                if(test)
                {
                    string path=Extract(Path.Combine(Path.GetTempPath(),"QuotaFlow-verify-"+Guid.NewGuid().ToString("N")));
                    using(var child=Process.Start(new ProcessStartInfo(path,"--self-test"){UseShellExecute=false}))
                        return child!=null&&child.WaitForExit(40000)?child.ExitCode:10;
                }
                Application.EnableVisualStyles();
                while(Mutex.TryOpenExisting(MutexName,out var handle))
                {
                    handle.Dispose();
                    if(MessageBox.Show("同步助手仍在运行。请在右下角系统托盘中右键 QuotaFlow，选「退出助手」，再点「重试」。无需断开电脑。",
                        Title,MessageBoxButtons.RetryCancel,MessageBoxIcon.Information)!=DialogResult.Retry)return 0;
                }
                var choice=MessageBox.Show("将把同步助手安装到本机用户目录，创建开始菜单快捷方式，并保留现有配对。\n\n"+
                    "是否同时检测并修复？\n\n「是」会按需下载并校验 OpenAI Codex、Google Antigravity 的官方工具，最多约 543 MB。不会覆盖你的客户端。\n"+
                    "「否」只安装助手并检测。「取消」退出。",
                    Title,MessageBoxButtons.YesNoCancel,MessageBoxIcon.Information);
                if(choice==DialogResult.Cancel)return 0;
                var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"QuotaFlowSync","App");
                var folder=Path.Combine(root,Application.ProductVersion.Split('+')[0]+"-"+Guid.NewGuid().ToString("N").Substring(0,10));
                string exe=Extract(folder);
                Link(exe);
                Process.Start(new ProcessStartInfo(exe,choice==DialogResult.Yes?"--repair":"--check"){UseShellExecute=false,WorkingDirectory=folder});
                return 0;
            }
            catch
            {
                if(!test)MessageBox.Show("安装未完成。请检查下载文件、可用空间和本机应用目录权限。也可以使用 Release 中的 ZIP 便携版。",
                    Title,MessageBoxButtons.OK,MessageBoxIcon.Error);
                return 1;
            }
        }
    }
}
