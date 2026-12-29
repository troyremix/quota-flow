using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Win32;

namespace QuotaFlow
{
    internal sealed partial class Dashboard
    {
        int Px(int value) => (int)Math.Round(value*DeviceDpi/96.0);

        Button ActionButton(string text,EventHandler action,bool primary=false)
        {
            var item=new Button{
                Text=text,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,Padding=new Padding(Px(7),Px(4),Px(7),Px(4)),
                FlatStyle=FlatStyle.Flat,BackColor=primary?Color.FromArgb(40,104,237):Color.FromArgb(238,244,255),
                ForeColor=primary?Color.White:Color.FromArgb(35,81,170),Cursor=Cursors.Hand,UseVisualStyleBackColor=false
            };
            item.FlatAppearance.BorderSize=0;
            item.Click+=action;
            return item;
        }
        void SetControls()
        {
            locationBar.Visible=true;
            locationBar.Text="私密版    "+origin;
            toolbar.Visible=true;
            while(toolbar.Controls.Count>0)toolbar.Controls[0].Dispose();
            toolbar.Controls.Add(ActionButton("检测修复",(_,e)=>Repair(false),true));
            toolbar.Controls.Add(ActionButton("重新登录",async (_,e)=>await Connect()));
            toolbar.Controls.Add(ActionButton("浏览器连接",(_,e)=>UseBrowser()));
            toolbar.Controls.Add(ActionButton("托盘",(_,e)=>Hide()));
            var chk=new CheckBox{AutoSize=true,Text="随 Windows 启动",Margin=new Padding(Px(5),Px(10),0,0)};
            string run="\""+Application.ExecutablePath+"\" --tray";
            try
            {
                using(var key=Registry.CurrentUser.OpenSubKey(RunKey))
                    chk.Checked=run==(key?.GetValue(RunName) as string);
                chk.Click+=(_,e)=>{
                    try
                    {
                        using(var key=Registry.CurrentUser.CreateSubKey(RunKey))
                        {
                            if(chk.Checked)key.SetValue(RunName,run);
                            else if((key.GetValue(RunName) as string)==run)key.DeleteValue(RunName,false);
                        }
                    }
                    catch{chk.Checked=!chk.Checked;MessageBox.Show("系统没有允许更改登录启动设置。",Text);}
                };
            }
            catch{chk.Enabled=false;}
            toolbar.Controls.Add(chk);
        }
        FlowLayoutPanel Message(string title,string description)
        {
            var panel=new FlowLayoutPanel{Dock=DockStyle.Fill,AutoScroll=true,FlowDirection=FlowDirection.TopDown,
                WrapContents=false,Padding=new Padding(Px(32),Px(42),Px(24),Px(15))};
            panel.Controls.Add(new Label{Text="QuotaFlow   /   Windows",AutoSize=true,ForeColor=Color.FromArgb(40,104,237),
                Font=new Font(Font.FontFamily,12F,FontStyle.Bold),Margin=new Padding(0,0,0,Px(30))});
            panel.Controls.Add(new Label{Text=title,AutoSize=true,Font=new Font(Font.FontFamily,18F,FontStyle.Bold),Margin=new Padding(0,0,0,Px(14))});
            panel.Controls.Add(new Label{Text=description,AutoSize=true,MaximumSize=new Size(Px(440),0),ForeColor=Color.FromArgb(68,88,119),
                Margin=new Padding(0,0,0,Px(18))});
            body.Controls.Add(panel);
            return panel;
        }
        void Setup()
        {
            toolbar.Visible=false;
            locationBar.Visible=false;
            var panel=Message("连接你的私密版","在 QuotaFlow 的「设置 → 自动同步」中复制私密版地址，粘贴到这里。登录与手机相同的 ChatGPT 账号后，就能连接这台电脑。");
            var input=new TextBox{Width=Px(432),AccessibleName="QuotaFlow 私密版地址",Font=new Font("Segoe UI",12F)};
            var warning=new Label{AutoSize=true,MaximumSize=new Size(Px(432),0),ForeColor=Color.FromArgb(165,59,25)};
            var connect=ActionButton("打开私密版",async (_,e)=>{
                var valid=QuotaFlow.Location.Validate(input.Text);
                if(valid==null){warning.Text="地址不匹配。请粘贴完整的 QuotaFlow 私密版网址。";return;}
                try{File.WriteAllText(addressFile,valid);}
                catch{warning.Text="无法保存地址，请检查本机文件夹权限。";return;}
                origin=valid;
                AcceptButton=null;
                await Connect();
            },true);
            panel.Controls.Add(input);
            panel.Controls.Add(warning);
            panel.Controls.Add(connect);
            panel.Controls.Add(new Label{AutoSize=true,MaximumSize=new Size(Px(436),0),
                Text="助手通过官方客户端读取 Codex 和 Antigravity 的额度与可选模型。会话记录可在托盘菜单单独开启。请勿粘贴密码、API 密钥或登录令牌。",
                ForeColor=Color.FromArgb(92,110,143),Margin=new Padding(0,Px(28),0,0)});
            AcceptButton=connect;
            input.Focus();
        }
    }
}
