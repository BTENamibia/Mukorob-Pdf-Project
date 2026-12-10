param([string]$Path)
$root=Split-Path -Parent $MyInvocation.MyCommand.Path
$port=8787
$alive=$false
try { $alive=(Test-NetConnection -ComputerName 127.0.0.1 -Port $port -WarningAction SilentlyContinue).TcpTestSucceeded } catch {}
if(-not $alive){ Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $root 'serve.ps1'),'-Port',$port) | Out-Null; Start-Sleep -Milliseconds 700 }
$url="http://127.0.0.1:$port/"\nif(-not [string]::IsNullOrWhiteSpace($Path)){\n  $resolved=(Resolve-Path -LiteralPath $Path -ErrorAction Stop).Path\n  if([IO.Path]::GetExtension($resolved).ToLowerInvariant() -ne '.pdf'){throw 'Please select a PDF file.'}\n  $enc=[Uri]::EscapeDataString($resolved)\n  $url="http://127.0.0.1:$port/?open=$enc"\n}
$edge=(Get-Command msedge.exe -ErrorAction SilentlyContinue).Source
if($edge){ Start-Process $edge -ArgumentList @('--app='+$url) }
else { Start-Process $url }
