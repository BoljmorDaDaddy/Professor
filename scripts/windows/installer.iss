[Setup]
AppId={{9D3A6A53-ec76-4f54-95f3-1e1a407ee653}
AppName=ProfessorAI
AppVersion=0.1.0
AppPublisher=BoljmorDaDaddy
AppPublisherURL=https://github.com/BoljmorDaDaddy/Professor
DefaultDirName={localappdata}\Programs\ProfessorAI
DefaultGroupName=ProfessorAI
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
WizardStyle=modern
SetupIconFile={#Stage}\ProfessorAI.ico
UninstallDisplayIcon={app}\ProfessorAI.exe
DisableProgramGroupPage=yes
OutputBaseFilename=ProfessorAI-Setup-x64
Compression=lzma2/fast
SolidCompression=yes
AppMutex=Local\ProfessorAI.Windows
CloseApplications=no
ChangesAssociations=no

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"

[Files]
Source: "{#Stage}\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
Source: "{#Bootstrap}"; Flags: dontcopy

[Icons]
Name: "{userprograms}\ProfessorAI"; Filename: "{app}\ProfessorAI.exe"
Name: "{userdesktop}\ProfessorAI Desktop"; Filename: "{app}\ProfessorAI.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\ProfessorAI.exe"; Description: "Open ProfessorAI"; Flags: nowait postinstall skipifsilent

[Code]
function HasWebView: Boolean;
var
  Version: String;
  Key: String;
begin
  Key := 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := (RegQueryStringValue(HKLM32, Key, 'pv', Version) or RegQueryStringValue(HKCU, Key, 'pv', Version))
    and (Version <> '') and (Version <> '0.0.0.0');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if not HasWebView then begin
    ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
    if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code)
      or not HasWebView then
      Result := 'Microsoft Edge WebView2 is required. Check your internet connection and try setup again.';
  end;
end;
