param([Parameter(Position=0)][string]$Path, [switch]$ReturnUrl)
$ErrorActionPreference='Stop'
$base='http://127.0.0.1:8787/'
function Test-MukorobListener {
  try {
    $reply=Invoke-WebRequest -Uri ($base+'api/ready') -UseBasicParsing -TimeoutSec 2
    return $reply.Headers['X-Mukorob-Launch'] -eq '1'
  } catch { return $false }
}
try {
  if ($Path) {
    $file=Get-Item -LiteralPath $Path -ErrorAction Stop
    if ($file.PSIsContainer -or $file.Extension -ine '.pdf') {throw 'Choose a PDF document.'}
  }
  if (-not (Test-MukorobListener)) {
    $script=Join-Path $PSScriptRoot 'serve.ps1'
    $arguments='-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "'+$script+'" -Port 8787'
    $server=Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -WindowStyle Hidden -PassThru
    $deadline=[DateTime]::UtcNow.AddSeconds(20)
    do {
      Start-Sleep -Milliseconds 250
      if (Test-MukorobListener) {break}
      if ($server.HasExited -or [DateTime]::UtcNow -ge $deadline) {
        throw 'Mukorob App could not start its local reader. After updating, restart Windows once to close the old reader, then try again.'
      }
    } while ($true)
  }
  $url=$base
  if ($Path) {
    # Keep the path out of browser history and the served app directory.
    $folder=Join-Path $env:LOCALAPPDATA 'Mukorob PDF Launches'
    [void][IO.Directory]::CreateDirectory($folder)
    $cutoff=[DateTime]::UtcNow.AddMinutes(-30)
    Get-ChildItem -LiteralPath $folder -File -Filter '*.ticket' | Where-Object {
      $_.BaseName -match '^[a-f0-9]{32}$' -and $_.LastWriteTimeUtc -lt $cutoff
    } | ForEach-Object { [IO.File]::Delete($_.FullName) }
    $ticket=[Guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText((Join-Path $folder ($ticket+'.ticket')), $file.FullName)
    $url=$base+'#launch='+$ticket
  }
  if ($ReturnUrl) {return $url}
  # Older file-only updaters leave registered display names and shortcuts in place.
  if ($PSScriptRoot -eq (Join-Path $env:LOCALAPPDATA 'Mukorob PDF')) {
    try { & (Join-Path $PSScriptRoot 'windows-name.ps1') } catch { Write-Verbose $_.Exception.Message }
  }
  $edge=Get-Command msedge.exe -ErrorAction SilentlyContinue
  if ($edge) { Start-Process -FilePath $edge.Source -ArgumentList ('--app='+$url) }
  else { Start-Process -FilePath $url }
} catch {
  if ($ReturnUrl) {throw}
  Add-Type -AssemblyName PresentationFramework
  [void][System.Windows.MessageBox]::Show($_.Exception.Message,'Mukorob App','OK','Warning')
  exit 1
}
