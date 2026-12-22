#define AppName "EdgeClinical Scan Manager"
#define AppVersion "2.0.0"
[Setup]
AppId={{8B507A2B-CB16-43DA-BB63-18A29EE847C5}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=EdgeClinical
DefaultDirName={localappdata}\EdgeClinical\ScanManager
DefaultGroupName=EdgeClinical
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
MinVersion=10.0
OutputDir=artifacts
OutputBaseFilename=EdgeClinical_Scan_Manager_Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\EdgeClinicalScanManager.exe
AppMutex=Local\EdgeClinicalScanManager,Local\EdgeClinicalNativeScanCapture
CloseApplications=no
RestartApplications=no
InfoBeforeFile=PILOT.txt
#ifdef ReleaseSigning
SignTool=edgeclinical $f
SignedUninstaller=yes
#else
SignedUninstaller=no
#endif

[Files]
Source: "bin\EdgeClinicalScanManager.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "PILOT.txt"; DestDir: "{app}"; Flags: ignoreversion
[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked
[Icons]
Name: "{group}\EdgeClinical Scan Manager"; Filename: "{app}\EdgeClinicalScanManager.exe"
Name: "{userdesktop}\EdgeClinical Scan Manager"; Filename: "{app}\EdgeClinicalScanManager.exe"; Tasks: desktopicon
[Registry]
Root: HKCU; Subkey: "Software\Classes\edgeclinical-scan"; ValueType: string; ValueData: "URL:EdgeClinical Scan Manager"
Root: HKCU; Subkey: "Software\Classes\edgeclinical-scan"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\edgeclinical-scan\shell\open\command"; ValueType: string; ValueData: """{app}\EdgeClinicalScanManager.exe"" ""%1"""
[Run]
Filename: "{app}\EdgeClinicalScanManager.exe"; Description: "Open EdgeClinical Scan Manager"; Flags: nowait postinstall skipifsilent

[Code]
const
  ProtocolKey = 'Software\Classes\edgeclinical-scan';
function NativeCommand(): String;
begin
  Result := '"' + ExpandConstant('{localappdata}\EdgeClinical\ScanManager\EdgeClinicalScanManager.exe') + '" "%1"';
end;
function LegacyCommand(): String;
begin
  Result := '"' + ExpandConstant('{win}\System32\WindowsPowerShell\v1.0\powershell.exe') + '" -NoProfile -STA -WindowStyle Hidden -File "' +
    ExpandConstant('{localappdata}\EdgeClinical\ScanConnector\Scan.ps1') + '" "%1"';
end;
function InitializeSetup(): Boolean;
var Existing: String;
begin
  Result := True;
  if RegKeyExists(HKCU, ProtocolKey) then begin
    if not RegQueryStringValue(HKCU, ProtocolKey + '\shell\open\command', '', Existing) then Existing := '';
    if (CompareText(Existing, NativeCommand()) <> 0) and (CompareText(Existing, LegacyCommand()) <> 0) then begin
      MsgBox('The scan protocol is registered to a different application. Contact IT.', mbError, MB_OK);
      Result := False;
    end;
  end else if RegKeyExists(HKLM, ProtocolKey) then begin
    MsgBox('A system-wide scan protocol already exists. Contact IT.', mbError, MB_OK);
    Result := False;
  end;
end;
procedure RemoveOwnStartup();
var Shell, Link: Variant;
    LinkPath, Target, Args: String;
begin
  LinkPath := ExpandConstant('{userstartup}\EdgeClinical Scan Manager.lnk');
  if not FileExists(LinkPath) then Exit;
  try
    Shell := CreateOleObject('WScript.Shell'); Link := Shell.CreateShortcut(LinkPath);
    Target := Link.TargetPath; Args := Link.Arguments;
    if (CompareText(Target, ExpandConstant('{app}\EdgeClinicalScanManager.exe')) = 0) and (Args = '--tray') then
      DeleteFile(LinkPath);
  except
    Log('Startup link retained; IT may review it.');
  end;
end;
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var Existing: String;
begin
  if CurUninstallStep = usUninstall then begin
    if RegQueryStringValue(HKCU, ProtocolKey + '\shell\open\command', '', Existing) and (CompareText(Existing, NativeCommand()) = 0) then
      RegDeleteKeyIncludingSubkeys(HKCU, ProtocolKey);
    RemoveOwnStartup();
    { Never delete ScanInbox, preferences, or old installation files. }
  end;
end;
