# Exercise the installed PowerShell launcher with Windows PowerShell 5.1.
$ErrorActionPreference='Stop'
$folder=Join-Path $env:RUNNER_TEMP 'Mukorob PDF smoke test'
[void][IO.Directory]::CreateDirectory($folder)
Copy-Item -LiteralPath 'open-pdf.ps1','serve.ps1','office-convert.ps1','windows-name.ps1' -Destination $folder
. (Join-Path $folder 'office-convert.ps1')
$rejected=$false
try {
  Invoke-MukorobOfficeConversion -OfficeProgram '' -SourceBytes ([byte[]](1..8)) -Extension 'zip' -Format 'modern'
} catch { $rejected=$_.Exception.Message -eq 'Invalid conversion request' }
if(-not $rejected){throw 'Unexpected Office format was accepted'}
$launcher=Join-Path $folder 'open-pdf.ps1'
# Exercise the display-name migration only against synthetic shortcuts.
$shell=New-Object -ComObject WScript.Shell
$oldLink=Join-Path $folder 'Mukorob PDF.lnk'
$unrelated=Join-Path $folder 'Mukorob PDF Update.lnk'
foreach ($file in @($oldLink,$unrelated)) {
  $link=$shell.CreateShortcut($file)
  $link.TargetPath=Join-Path $PSHOME 'powershell.exe'
  $link.WorkingDirectory=$folder
  $link.Arguments='-NoProfile -File "'+$launcher+'"'
  $link.Save()
}
$rename=Join-Path $folder 'windows-name.ps1'
& $rename -ShortcutFolders $folder -ShortcutsOnly
& $rename -ShortcutFolders $folder -ShortcutsOnly
$newLink=Join-Path $folder 'Mukorob App.lnk'
if ((Test-Path -LiteralPath $oldLink) -or -not (Test-Path -LiteralPath $newLink) -or -not (Test-Path -LiteralPath $unrelated)) {
  throw 'Shortcut upgrade changed the wrong files'
}
if ($shell.CreateShortcut($newLink).Arguments -ne $link.Arguments) {throw 'Shortcut arguments changed'}
Write-Host 'Windows shortcut migration passed.'
$leaf='Tax 50% #1 & [A] '+[char]0x00F6+'.PDF'
$sample=Join-Path $folder $leaf
[IO.File]::WriteAllText($sample,'%PDF-1.7 dummy handoff')
function Send-Launch([string]$token) {
  Invoke-WebRequest -Uri 'http://127.0.0.1:8787/api/open' -UseBasicParsing -Method Post -Headers @{'X-Mukorob-Launch'=$token}
}
$url=& $launcher $sample -ReturnUrl
if ($url -cnotmatch '^http://127\.0\.0\.1:8787/#launch=([a-f0-9]{32})$') {throw 'Invalid launch URL'}
$token=$Matches[1]
$result=Send-Launch $token
if ([Uri]::UnescapeDataString([string]$result.Headers['X-Mukorob-Name']) -cne $leaf) {throw 'Name mismatch'}
if ([Text.Encoding]::UTF8.GetString($result.RawContentStream.ToArray()) -ne '%PDF-1.7 dummy handoff') {throw 'Bytes mismatch'}
$denied=$false
try { Send-Launch $token | Out-Null } catch { $denied=[int]$_.Exception.Response.StatusCode -eq 404 }
if (-not $denied) {throw 'Launch was reusable'}
if ((& $launcher -ReturnUrl) -ne 'http://127.0.0.1:8787/') {throw 'Warm start failed'}
$url=& $launcher $sample -ReturnUrl
$second=Send-Launch ($url.Split('=')[-1])
if ($second.StatusCode -ne 200) {throw 'Second launch failed'}
Write-Host 'Windows launch passed with spaces, Unicode, special characters, repeat open and one-time delivery.'
