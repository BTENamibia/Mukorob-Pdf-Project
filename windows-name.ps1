# Older Windows updaters replace only the application files. Refresh labels in
# place without changing the installation path, the ProgID or the user's defaults.
param([string[]]$ShortcutFolders, [switch]$ShortcutsOnly)
$ErrorActionPreference='Stop'
if (-not $ShortcutFolders) {
  $ShortcutFolders=@([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))
}
foreach ($dir in $ShortcutFolders) {
  if (-not $dir) {continue}
  foreach ($label in @('Mukorob PDF','Mukorob PDF Update')) {
    $old=Join-Path $dir ($label+'.lnk')
    if (-not (Test-Path -LiteralPath $old -PathType Leaf)) {continue}
    $script=if ($label -eq 'Mukorob PDF') {'open-pdf.ps1'} else {'update.ps1'}
    $expected=Join-Path $PSScriptRoot $script
    $shell=New-Object -ComObject WScript.Shell
    $link=$shell.CreateShortcut($old)
    if ($link.WorkingDirectory -ne $PSScriptRoot -or
        [IO.Path]::GetFileName($link.TargetPath) -ine 'powershell.exe' -or
        $link.Arguments -notmatch [regex]::Escape('"'+$expected+'"')) {continue}
    $newLabel=$label.Replace('Mukorob PDF','Mukorob App')
    $new=Join-Path $dir ($newLabel+'.lnk')
    if (Test-Path -LiteralPath $new) {
      # When Setup has already created the replacement, retire only a matching duplicate.
      $other=$shell.CreateShortcut($new)
      if ($other.WorkingDirectory -eq $link.WorkingDirectory -and $other.TargetPath -eq $link.TargetPath -and $other.Arguments -eq $link.Arguments) {
        Remove-Item -LiteralPath $old
      }
    } else {
      $link.Description=$newLabel
      $link.Save()
      Rename-Item -LiteralPath $old -NewName ($newLabel+'.lnk')
    }
  }
}
if ($ShortcutsOnly) {return}
$cap='HKCU:\Software\MukorobPDF\Capabilities'
if ((Get-ItemProperty -LiteralPath $cap -ErrorAction SilentlyContinue).ApplicationName -eq 'Mukorob PDF') {
  Set-ItemProperty -LiteralPath $cap -Name ApplicationName -Value 'Mukorob App'
  Set-ItemProperty -LiteralPath $cap -Name ApplicationDescription -Value 'Mukorob App for PDFs and Office documents'
}
$cls='HKCU:\Software\Classes\MukorobPDF'
if ((Test-Path -LiteralPath $cls) -and (Get-Item -LiteralPath $cls).GetValue('') -eq 'Mukorob PDF document') {
  Set-Item -LiteralPath $cls -Value 'PDF document (Mukorob App)'
}
foreach ($key in @('MukorobPDF','{F5A4A5E6-18C8-4B0E-B553-A8BA9904A351}_is1')) {
  $path='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\'+$key
  $old=(Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue).DisplayName
  if ($old -match '^Mukorob PDF( version [0-9.]+)?$') {
    Set-ItemProperty -LiteralPath $path -Name DisplayName -Value ($old -replace '^Mukorob PDF','Mukorob App')
  }
}
