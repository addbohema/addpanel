#define PanelVersion "1.2.1"

[Setup]
AppId={{9212B36B-C4DB-4DF7-80A4-0317AA030444}
AppName=Panel ADD
AppVersion={#PanelVersion}
DefaultDirName={localappdata}\Programs\Panel ADD
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\release
OutputBaseFilename=Panel ADD Setup {#PanelVersion}
SetupIconFile=PanelADD.ico
UninstallDisplayIcon={app}\resources\app\PanelADD.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=*.exe
RestartApplications=no

[Languages]
Name: "polish"; MessagesFile: "compiler:Languages\Polish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[Files]
Source: "..\build\electron-windows\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Panel ADD"; Filename: "{app}\Panel ADD.exe"; IconFilename: "{app}\resources\app\PanelADD.ico"
Name: "{userdesktop}\Panel ADD"; Filename: "{app}\Panel ADD.exe"; IconFilename: "{app}\resources\app\PanelADD.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\Panel ADD.exe"; Description: "{cm:LaunchProgram,Panel ADD}"; Flags: nowait postinstall skipifsilent
