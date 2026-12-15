#define MyAppVersion "0.13.0"
#define MyAppName "Mukorob PDF"
[Setup]
AppId={{F5A4A5E6-18C8-4B0E-B553-A8BA9904A351}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=Bradz Trading Enterprises CC
DefaultDirName={localappdata}\Mukorob PDF
DefaultGroupName=Mukorob PDF
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=Mukorob-PDF-Setup-v{#MyAppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ChangesAssociations=yes
SetupIconFile=..\icons\mukorob.ico
UninstallDisplayIcon={app}\icons\mukorob.ico
CloseApplications=yes

[Files]
Source: "..\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: ".git\*,.github\*,android\*,windows\*,tests\*,docs\*,supabase\*,node_modules\*,dist\*,package-lock.json,package.json"

[Icons]
Name: "{autoprograms}\Mukorob PDF"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\open-pdf.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\icons\mukorob.ico"
Name: "{autodesktop}\Mukorob PDF"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\open-pdf.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\icons\mukorob.ico"; Tasks: desktopicon

Name: "{autoprograms}\Mukorob PDF Update"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -File ""{app}\update.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\icons\mukorob.ico"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Registry]
Root: HKCU; Subkey: "Software\Classes\MukorobPDF"; ValueType: string; ValueName: ""; ValueData: "Mukorob PDF document"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\MukorobPDF\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\icons\mukorob.ico,0"
Root: HKCU; Subkey: "Software\Classes\MukorobPDF\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{sys}\WindowsPowerShell\v1.0\powershell.exe"" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\open-pdf.ps1"" ""%1"""
Root: HKCU; Subkey: "Software\Classes\.pdf\OpenWithProgids"; ValueType: none; ValueName: "MukorobPDF"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\MukorobPDF\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Mukorob PDF"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\MukorobPDF\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Mukorob PDF Reader & Editor"
Root: HKCU; Subkey: "Software\MukorobPDF\Capabilities\FileAssociations"; ValueType: string; ValueName: ".pdf"; ValueData: "MukorobPDF"
Root: HKCU; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "MukorobPDF"; ValueData: "Software\MukorobPDF\Capabilities"; Flags: uninsdeletevalue

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\open-pdf.ps1"""; Description: "Launch Mukorob PDF"; Flags: nowait postinstall skipifsilent
