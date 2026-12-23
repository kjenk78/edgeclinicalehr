using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Reflection;

[assembly: AssemblyTitle("EdgeClinical Scan Manager")]
[assembly: AssemblyCompany("EdgeClinical")]
[assembly: AssemblyProduct("EdgeClinical Scan Manager")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

internal static class Program
{
    const string Jpeg="{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}", Tiff="{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}";
#if STORE_PACKAGE
    // MSIX virtualizes new AppData files. Use a dedicated current-user profile
    // folder outside AppData so the separately running browser sees identical bytes.
    // No shared/synced folder, extra filesystem capability, or virtualization opt-out.
    static readonly bool StoreEdition=true;
    static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    static readonly string Root=Path.Combine(Local,"EdgeClinicalScanManager");
#else
    static readonly bool StoreEdition=false;
    static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Root=Path.Combine(Local,"EdgeClinical");
#endif
    static readonly string Inbox=Path.Combine(Root,"ScanInbox");
    static readonly string Prefs=Path.Combine(Root,"ScanConnector","preferences.json");
    static readonly string Startup=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"EdgeClinical Scan Manager.lnk");
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer { MaxJsonLength=8192, RecursionLimit=8 };
    static readonly Regex JobUri=new Regex(@"\Aedgeclinical-scan:([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/?\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    static string PathFor(string id,string suffix) { return Path.Combine(Inbox,"scan-"+id+suffix); }
    static string JobId(string uri) { var m=JobUri.Match(uri??"");return m.Success?m.Groups[1].Value.ToLowerInvariant():null; }
    static void SafeDirectory(string dir) {
        Directory.CreateDirectory(dir);
        if ((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0) throw new IOException("Redirected scan directories are not supported.");
    }
    static void Init() {
        // No network access, no patient data passed in a URL. Only local user folders.
        if(string.IsNullOrEmpty(Local))throw new IOException("No local profile.");
        SafeDirectory(Local);SafeDirectory(Root);SafeDirectory(Inbox);SafeDirectory(Path.GetDirectoryName(Prefs));
        string marker=Path.Combine(Inbox,"edgeclinical-connector.json");
        AtomicText(marker,"{\"connector\":\"EdgeClinical Scan Connector\",\"version\":2,\"managerVersion\":\"2.0.0\",\"edition\":\""+(StoreEdition?"store":"desktop")+"\"}");
    }
    static void AtomicText(string path,string value) {
        string tmp=path+"."+Guid.NewGuid().ToString("N")+".part";
        try {
            if(File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("Unsafe file.");
            using(var f=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            using(var w=new StreamWriter(f,new UTF8Encoding(false)))w.Write(value);
            if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
        } finally { TryDelete(tmp); }
    }
    static void TryDelete(string path) {try{File.Delete(path);}catch{}}
    static bool PlainFile(string p) {return File.Exists(p)&&(File.GetAttributes(p)&(FileAttributes.ReparsePoint|FileAttributes.Directory))==0;}
    static object Com(string progId) {var t=Type.GetTypeFromProgID(progId,true);return Activator.CreateInstance(t);}
    static void Release(object obj) {try{if(obj!=null&&Marshal.IsComObject(obj))Marshal.FinalReleaseComObject(obj);}catch{}}
    class Preference {public string deviceId {get;set;} public string mode {get;set;} public bool startAtLogon {get;set;}}
    static Preference LoadPrefs() {
        var p=new Preference{deviceId="",mode="single"};
        try {
            if(PlainFile(Prefs)&&new FileInfo(Prefs).Length<=8192){
                var v=Json.Deserialize<Preference>(File.ReadAllText(Prefs));
                if(v!=null&&v.deviceId!=null&&v.deviceId.Length<=2048&&new[]{"single","manual","driver"}.Contains(v.mode))return v;
            }
        }catch{}
        return p;
    }
    class Scanner {
        public string Id,Name;
        public override string ToString(){return Name;}
    }
    static List<Scanner> Scanners() {
        var rows=new List<Scanner>(); dynamic manager=Com("WIA.DeviceManager");dynamic infos=null;
        try{
            infos=manager.DeviceInfos;
            for(int n=1;n<=(int)infos.Count;n++){
                dynamic info=null;
                try{
                    info=infos.Item(n);if((int)info.Type!=1)continue;
                    string id=(string)info.DeviceID,name=id;
                    try{name=(string)info.Properties.Item("Name").Value;}catch{}
                    rows.Add(new Scanner{Id=id,Name=name});
                }finally{Release(info);}
            }
        }finally{Release(infos);Release(manager);}
        return rows;
    }
    static object Connect(string id) {
        dynamic manager=Com("WIA.DeviceManager"),infos=null;
        try{
            infos=manager.DeviceInfos;
            for(int n=1;n<=(int)infos.Count;n++){
                dynamic info=null;
                try{info=infos.Item(n);if((int)info.Type==1&&(string)info.DeviceID==id)return info.Connect();}
                finally{Release(info);}
            }
        }finally{Release(infos);Release(manager);}
        throw new IOException("Selected scanner unavailable.");
    }
    static object Acquire(string id,string format) {
        dynamic dlg=Com("WIA.CommonDialog"),dev=null,items=null,item=null;
        try{
            if(String.IsNullOrEmpty(id))return dlg.ShowAcquireImage(1,0,65536,format,true,true,false);
            dev=Connect(id);items=dlg.ShowSelectItems(dev,0,65536,true,true,false);
            if(items==null||(int)items.Count==0)return null;
            item=items.Item(1);return dlg.ShowTransfer(item,format,false);
        }finally{Release(item);Release(items);Release(dev);Release(dlg);}
    }
    static bool OwnStartup(dynamic shortcut) {
        string target=(string)shortcut.TargetPath,args=(string)shortcut.Arguments;
        bool ours=String.Equals(target,Application.ExecutablePath,StringComparison.OrdinalIgnoreCase)&&args=="--tray";
        // Migrate only the exact older scan-manager shortcut.
        string oldPs=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"System32","WindowsPowerShell","v1.0","powershell.exe");
        string oldArgs="-NoProfile -STA -WindowStyle Hidden -File \""+Path.Combine(Root,"ScanConnector","Manager.ps1")+"\" -Tray";
        return ours||(String.Equals(target,oldPs,StringComparison.OrdinalIgnoreCase)&&args==oldArgs);
    }
    static void SetStartup(bool enable) {
        dynamic shell=Com("WScript.Shell"),shortcut=null;
        try{
            shortcut=shell.CreateShortcut(Startup);
            if(File.Exists(Startup)&&!OwnStartup(shortcut))throw new IOException("Startup shortcut belongs to another application.");
            if(!enable){if(File.Exists(Startup))File.Delete(Startup);return;}
            shortcut.TargetPath=Application.ExecutablePath;shortcut.Arguments="--tray";shortcut.WorkingDirectory=Application.StartupPath;shortcut.Description="EdgeClinical Scan Manager";shortcut.Save();
        }finally{Release(shortcut);Release(shell);}
    }
    static bool StartupExists(){
        if(!File.Exists(Startup))return false;
        dynamic shell=null,shortcut=null;
        try{shell=Com("WScript.Shell");shortcut=shell.CreateShortcut(Startup);return OwnStartup(shortcut);}
        catch{return false;}finally{Release(shortcut);Release(shell);}
    }
    static void SavePrefs(Preference p){
        if(p.deviceId==null||p.deviceId.Length>2048||!new[]{"single","manual","driver"}.Contains(p.mode))throw new IOException("Invalid preference.");
        // The Store recognizes the manifest protocol on demand; do not create
        // a shortcut into a versioned WindowsApps path or modify legacy startup.
        if(StoreEdition)p.startAtLogon=false; else SetStartup(p.startAtLogon);
        AtomicText(Prefs,Json.Serialize(p));
    }
    static void Manager(bool trayOnly) {
        bool held=false;using(var mutex=new Mutex(false,@"Local\EdgeClinicalScanManager")){
            try{try{held=mutex.WaitOne(0);}catch(AbandonedMutexException){held=true;}
                if(!held){if(!trayOnly)MessageBox.Show("Scan Manager is already running. Open it from the notification area.","EdgeClinical Scan Manager");return;}
                var preference=LoadPrefs();
                using(var form=new Form{Text="EdgeClinical Scan Manager",ClientSize=new Size(580,442),StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,Font=new Font("Segoe UI",10),BackColor=Color.White})
                using(var tray=new NotifyIcon{Icon=SystemIcons.Information,Text="EdgeClinical Scan Manager",Visible=true})
                using(var menu=new ContextMenuStrip()){
                    form.Controls.Add(new Label{Text="Scanner setup",Font=new Font("Segoe UI",19,FontStyle.Bold),ForeColor=Color.FromArgb(22,86,82),Bounds=new Rectangle(20,12,510,40)});
                    form.Controls.Add(new Label{Text="Choose a scanner for this Windows account.",Bounds=new Rectangle(22,60,505,24)});
                    var devices=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Bounds=new Rectangle(22,91,382,30)};
                    var refresh=new Button{Text="Refresh",Bounds=new Rectangle(414,91,112,31)};
                    var test=new Button{Text="Test connection",Bounds=new Rectangle(22,132,150,34)};
                    var status=new Label{Text="Checking devices...",Bounds=new Rectangle(182,132,344,53)};
                    var modes=new[]{"single","manual","driver"};
                    var mode=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Bounds=new Rectangle(22,207,504,30)};
                    mode.Items.AddRange(new object[]{"Single page","Manual batch (up to six pages)","Driver multipage / duplex (experimental)"});
                    mode.SelectedIndex=Math.Max(0,Array.IndexOf(modes,preference.mode));
                    var start=new CheckBox{Text=StoreEdition?"Store edition starts from the EHR when needed":"Start Scan Manager in the notification area at Windows sign-in",Bounds=new Rectangle(22,248,535,31),Enabled=!StoreEdition,Checked=!StoreEdition&&preference.startAtLogon&&StartupExists()};
                    var folderLabel=new Label{Text="ScanInbox folder (select in EHR scanner settings)",Bounds=new Rectangle(22,283,535,22)};
                    var folderPath=new TextBox{Text=Inbox,ReadOnly=true,Bounds=new Rectangle(22,307,402,29)};
                    var copyPath=new Button{Text="Copy path",Bounds=new Rectangle(434,305,122,31)};
                    copyPath.Click+=(s,e)=>{try{Clipboard.SetText(Inbox);status.Text="ScanInbox path copied. Paste it in the EHR folder chooser.";}catch{status.Text="Copy the displayed folder path manually."; }};
                    var note=new Label{Text="Start scans only from the EHR and review every page. Test with fictional documents until clinical use is approved.",Bounds=new Rectangle(22,345,535,50),ForeColor=Color.DimGray};
                    var save=new Button{Text="Save preferences",Bounds=new Rectangle(22,401,165,31)};
                    var close=new Button{Text="Hide",Bounds=new Rectangle(450,401,106,31)};
                    form.Controls.AddRange(new Control[]{devices,refresh,test,status,new Label{Text="Preferred capture mode",Bounds=new Rectangle(22,183,504,23)},mode,start,folderLabel,folderPath,copyPath,note,save,close});
                    Action reload=()=>{string selected=devices.SelectedItem is Scanner?((Scanner)devices.SelectedItem).Id:preference.deviceId;
                        devices.Items.Clear();devices.Items.Add("Ask which scanner each time");devices.SelectedIndex=0;
                        try{var list=Scanners();foreach(var row in list)devices.Items.Add(row);
                            for(int i=1;i<devices.Items.Count;i++)if(((Scanner)devices.Items[i]).Id==selected){devices.SelectedIndex=i;break;}
                            status.Text=list.Count==0?"No WIA scanner detected. Check its driver.":list.Count+" WIA scanner(s) found.";
                        }catch{status.Text="WIA unavailable. Check the manufacturer driver.";}
                    };
                    refresh.Click+=(s,e)=>reload();
                    test.Click+=(s,e)=>{var row=devices.SelectedItem as Scanner;if(row==null){status.Text="Choose a scanner to test.";return;}object dev=null;try{dev=Connect(row.Id);status.Text="Connected. Test a fictional page in the EHR.";}catch{status.Text="Connection failed. Check the device and driver.";}finally{Release(dev);}};
                    save.Click+=(s,e)=>{try{var row=devices.SelectedItem as Scanner;preference=new Preference{deviceId=row==null?"":row.Id,mode=modes[mode.SelectedIndex],startAtLogon=start.Checked};SavePrefs(preference);status.Text="Preferences saved.";}catch{status.Text="Could not save preferences. Contact IT.";}};
                    bool exiting=false;Action open=()=>{reload();form.Show();form.WindowState=FormWindowState.Normal;form.Activate();};
                    menu.Items.Add("Open Scan Manager",null,(s,e)=>open());menu.Items.Add("Exit",null,(s,e)=>{exiting=true;form.Close();Application.ExitThread();});
                    tray.ContextMenuStrip=menu;tray.DoubleClick+=(s,e)=>open();close.Click+=(s,e)=>form.Hide();
                    form.FormClosing+=(s,e)=>{if(!exiting&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;form.Hide();}};
                    reload();if(!trayOnly)form.Show();Application.Run();tray.Visible=false;
                }
            }finally{if(held)mutex.ReleaseMutex();}
        }
    }
    class Request {public int Version,Limit,Seconds;}
    static Request ParseRequest(string value){
        if(value==null||value.Length>1024)throw new IOException("Invalid request.");
        if(Regex.IsMatch(value,@"\A[0-9]{1,20}\z"))return new Request{Version=1,Limit=1,Seconds=120};
        var obj=Json.DeserializeObject(value) as Dictionary<string,object>;object v,n;
        if(obj==null||!obj.TryGetValue("v",out v)||!(v is int)||(int)v!=2||!obj.TryGetValue("remaining",out n)||!(n is int)||(int)n<1||(int)n>6)throw new IOException("Invalid request.");
        return new Request{Version=2,Limit=(int)n,Seconds=300};
    }
    static bool Fresh(string req,int seconds,string cancel){
        try{if(!PlainFile(req)||File.Exists(cancel))return false;var age=(DateTime.UtcNow-File.GetLastWriteTimeUtc(req)).TotalSeconds;return age>=-5&&age<seconds;}catch{return false;}
    }
    static void CapturePages(object wia,int remain,string id,List<string> parts,Func<bool> valid) {
        if(wia==null)throw new OperationCanceledException();
        dynamic image=wia;dynamic data=null;
        try{
            data=image.FileData;int len=(int)data.Count;if(len<1||len>75497472)throw new IOException("Image size invalid.");
            byte[] bytes=(byte[])data.BinaryData;if(bytes.Length<1||bytes.Length>75497472)throw new IOException("Image size invalid.");
            using(var stream=new MemoryStream(bytes,false))
            using(var frame=Image.FromStream(stream,true,true)){
                if(frame.FrameDimensionsList.Length==0)throw new IOException("Image invalid.");
                var dimension=new FrameDimension(frame.FrameDimensionsList[0]);int count=frame.GetFrameCount(dimension);
                if(count<1||count>remain)throw new IOException("Page count invalid.");
                for(int i=0;i<count;i++){
                    if(!valid())throw new OperationCanceledException();
                    frame.SelectActiveFrame(dimension,i);
                    if(frame.Width<=0||frame.Height<=0||(long)frame.Width*frame.Height>40000000)throw new IOException("Image resolution too large.");
                    string path=PathFor(id,"-"+(parts.Count+1)+".part");
                    using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        parts.Add(path);
                        using(var bitmap=new Bitmap(frame.Width,frame.Height,PixelFormat.Format24bppRgb)){
                            using(var g=Graphics.FromImage(bitmap)){g.Clear(Color.White);g.DrawImage(frame,0,0,frame.Width,frame.Height);}
                            bitmap.Save(file,ImageFormat.Jpeg);
                        }
                        if(file.Length>12582912)throw new IOException("Page exceeds limit.");
                    }
                }
            }
        }finally{Release(data);Release(wia);}
    }
    static int Scan(string id){
        string req=PathFor(id,".request"),cancel=PathFor(id,".cancel"),manifest=PathFor(id,".json"),lockPath=PathFor(id,".lock"),manifestPart=PathFor(id,".json.part");
        if(!Fresh(req,300,cancel)||File.Exists(manifest)||File.Exists(PathFor(id,".jpg")))return 3;
        FileStream guard;try{guard=new FileStream(lockPath,FileMode.CreateNew,FileAccess.Write,FileShare.None);}catch{return 4;}
        var parts=new List<string>();var published=new List<string>();bool success=false,manifestOwned=false,held=false;
        using(var capture=new Mutex(false,@"Local\EdgeClinicalNativeScanCapture")){
            try{
                try{held=capture.WaitOne(0);}catch(AbandonedMutexException){held=true;}
                if(!held)throw new IOException("Another scan is in progress.");
                if(!PlainFile(req)||new FileInfo(req).Length>1024)throw new IOException("Invalid request.");
                var r=ParseRequest(File.ReadAllText(req));Func<bool> valid=()=>Fresh(req,r.Seconds,cancel);
                if(!valid())throw new OperationCanceledException();
                var p=LoadPrefs();string mode=r.Version==1||r.Limit==1?"single":p.mode;
                if(MessageBox.Show("Capture into the active EdgeClinical request (up to "+r.Limit+" pages)? Verify the document on the scanner.","EdgeClinical Scan Manager",MessageBoxButtons.OKCancel,MessageBoxIcon.Question)!=DialogResult.OK)throw new OperationCanceledException();
                do{
                    if(!valid())throw new OperationCanceledException();
                    CapturePages(Acquire(p.deviceId,mode=="driver"?Tiff:Jpeg),r.Limit-parts.Count,id,parts,valid);
                    if(mode!="manual"||parts.Count>=r.Limit)break;
                }while(MessageBox.Show("Captured "+parts.Count+" page(s). Place the next page or reverse side on the scanner. Capture another page?","EdgeClinical Scan Manager",MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes);
                if(!valid()||parts.Count<1)throw new OperationCanceledException();
                for(int i=0;i<parts.Count;i++){
                    if(!valid())throw new OperationCanceledException();
                    var dest=PathFor(id,r.Version==1?".jpg":"-"+(i+1)+".jpg");
                    File.Move(parts[i],dest);published.Add(dest);
                }
                if(!valid())throw new OperationCanceledException();
                if(r.Version==2){
                    using(var f=new FileStream(manifestPart,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        manifestOwned=true;using(var w=new StreamWriter(f,new UTF8Encoding(false)))w.Write("{\"v\":2,\"count\":"+published.Count+"}");
                    }
                    File.Move(manifestPart,manifest);manifestOwned=false;
                }
                success=true;
                // Browser revokes the request after reading. Native cleanup is a fallback.
                while(valid())Thread.Sleep(500);
                foreach(string page in published)TryDelete(page);if(r.Version==2)TryDelete(manifest);TryDelete(req);
                return 0;
            }catch(Exception ex){
                if(Fresh(req,300,cancel))try{using(var f=new FileStream(cancel,FileMode.CreateNew,FileAccess.Write,FileShare.None))using(var w=new StreamWriter(f))w.Write("Canceled or unable to scan");}catch{}
                if(!(ex is OperationCanceledException))MessageBox.Show("Scan did not complete. Confirm the scanner and driver. Use manual batch or Add scanned file if needed.","EdgeClinical Scan Manager",MessageBoxButtons.OK,MessageBoxIcon.Warning);
                return 5;
            }finally{
                foreach(string p in parts)TryDelete(p);
                if(!success)foreach(string p in published)TryDelete(p);
                if(manifestOwned)TryDelete(manifestPart);
                if(held)capture.ReleaseMutex();guard.Dispose();TryDelete(lockPath);
            }
        }
    }
    static void Assert(bool condition) {if(!condition)throw new Exception("Protocol self-test failed.");}
    static int SelfTest(){
        const string id="37b1a676-0542-4ca5-9ba4-956614efd390";
        Assert(JobId("edgeclinical-scan:"+id)==id);
        Assert(JobId("edgeclinical-scan:"+id+"/")==id);
        Assert(Path.GetFileName(Inbox)=="ScanInbox");
        if(StoreEdition)Assert(Root==Path.Combine(Local,"EdgeClinicalScanManager"));
        foreach(string invalid in new[]{"edgeclinical-scan:../other","edgeclinical-scan:"+id+"?x=1","file:"+id,"edgeclinical-scan:settings","edgeclinical-scan:abc"})Assert(JobId(invalid)==null);
        Assert(ParseRequest("1760000000000").Version==1);
        var r=ParseRequest("{\"v\":2,\"remaining\":6}");Assert(r.Limit==6&&r.Seconds==300);
        foreach(string invalid in new[]{"{}","{\"v\":2,\"remaining\":7}","{\"v\":2,\"remaining\":\"1\"}","{\"v\":1,\"remaining\":1}"}){
            bool failed=false;try{ParseRequest(invalid);}catch{failed=true;}Assert(failed);
        }
        return 0;
    }
    [STAThread]
    static int Main(string[] args){
        if(args.Length==1&&args[0]=="--self-test"){try{return SelfTest();}catch{return 10;}}
        if(args.Length>1)return 2;
        string uri=args.Length==1?args[0]:"";
        bool manager=uri==""||uri=="--tray"||uri=="edgeclinical-scan:settings"||uri=="edgeclinical-scan:settings/";
        string id=manager?null:JobId(uri);
        if(!manager&&id==null)return 2;
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        try{Init();if(manager){Manager(uri=="--tray");return 0;}return Scan(id);}
        catch{MessageBox.Show("Scan Manager could not open. Check this Windows account and contact IT.","EdgeClinical Scan Manager",MessageBoxButtons.OK,MessageBoxIcon.Warning);return 1;}
    }
}
