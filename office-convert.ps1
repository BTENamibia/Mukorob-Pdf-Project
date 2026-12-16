# Local LibreOffice adapter. All arguments and names are generated here.
function Invoke-MukorobOfficeConversion {
    param([string]$OfficeProgram,[byte[]]$SourceBytes,[string]$Extension,[string]$Format)
    $ErrorActionPreference='Stop'
    $filters=@{
        doc='writer';rtf='writer';docx='writer';odt='writer'
        ppt='impress';pptx='impress';odp='impress'
        xls='calc';xlsx='calc';ods='calc'
    }
    if ($Extension -cnotmatch '^[a-z0-9]{3,4}$' -or -not $filters.ContainsKey($Extension) -or
        $Format -cnotin @('pdf','archive','modern') -or $SourceBytes.Length -gt 32000000 -or $SourceBytes.Length -lt 8) {
        throw 'Invalid conversion request'
    }
    $kind=$filters[$Extension]
    $temp=Join-Path ([IO.Path]::GetTempPath()) ('Mukorob-'+[guid]::NewGuid().ToString('N'))
    $user=Join-Path $temp 'profile'
    $settings=Join-Path $user 'user'
    $output=Join-Path $temp 'output'
    $src=Join-Path $temp ("original."+$Extension)
    try {
        [void][IO.Directory]::CreateDirectory($settings)
        [void][IO.Directory]::CreateDirectory($output)
        $config=@'
<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
 <item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
 <item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
 <item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
</oor:items>
'@
        [IO.File]::WriteAllText((Join-Path $settings 'registrymodifications.xcu'),$config)
        [IO.File]::WriteAllBytes($src,$SourceBytes)
        $profile=[Uri]::new([IO.Path]::GetFullPath($user),[UriKind]::Absolute).AbsoluteUri
        $target='pdf'
        $filter='pdf:'+$kind+'_pdf_Export'
        if($Format -eq 'archive'){
            $filter+=':{"SelectPdfVersion":{"type":"long","value":"2"},"UseTaggedPDF":{"type":"boolean","value":"true"}}'
        }
        if($Format -eq 'modern'){
            $target=@{writer='docx';calc='xlsx';impress='pptx'}[$kind]
            $filter=$target
        }
        $opts=New-Object System.Diagnostics.ProcessStartInfo
        $opts.FileName=$OfficeProgram
        $opts.CreateNoWindow=$true
        $opts.UseShellExecute=$false
        $opts.WorkingDirectory=$temp
        $opts.Arguments='"-env:UserInstallation='+$profile+'" --headless --norestore --nodefault --nolockcheck --convert-to "'+$filter.Replace('"','\"')+'" --outdir "'+$output+'" "'+$src+'"'
        $proc=[Diagnostics.Process]::Start($opts)
        try {
            if(-not $proc.WaitForExit(150000)){
                try{if($PSVersionTable.PSVersion.Major -ge 7){$proc.Kill($true)}else{& "$env:SystemRoot\System32\taskkill.exe" /PID $proc.Id /T /F | Out-Null}}catch{}
                throw 'Conversion timed out'
            }
            $file=Join-Path $output ('original.'+$target)
            if($proc.ExitCode -ne 0 -or -not [IO.File]::Exists($file) -or (Get-Item -LiteralPath $file).Length -gt 80000000){throw 'No output'}
            $bytes=[IO.File]::ReadAllBytes($file)
            if($bytes.Length -lt 8 -or ($target -eq 'pdf' -and [Text.Encoding]::ASCII.GetString($bytes,0,5) -ne '%PDF-') -or
                ($target -ne 'pdf' -and [Text.Encoding]::ASCII.GetString($bytes,0,2) -ne 'PK')){throw 'Invalid output'}
            return @{Format=$target;Bytes=$bytes}
        }finally{$proc.Dispose()}
    }finally{
        if([IO.Directory]::Exists($temp)){[IO.Directory]::Delete($temp,$true)}
    }
}

function Send-MukorobConversion {
    param($Context,[string]$LocalOrigin)
    $req=$Context.Request
    if($req.HttpMethod -cne 'POST' -or $req.Headers['Origin'] -cne $LocalOrigin -or
       $req.Headers['Host'] -cne ([uri]$LocalOrigin).Authority -or $req.ContentLength64 -lt 8 -or $req.ContentLength64 -gt 32000000){
        $Context.Response.StatusCode=403;$Context.Response.Close();return
    }
    $program=Join-Path $env:ProgramFiles 'LibreOffice\program\soffice.com'
    if(-not [IO.File]::Exists($program)){
        $Context.Response.StatusCode=503;$Context.Response.Close();return
    }
    $memory=New-Object System.IO.MemoryStream
    try{
        $req.InputStream.CopyTo($memory)
        $result=Invoke-MukorobOfficeConversion -OfficeProgram $program -SourceBytes $memory.ToArray() -Extension $req.Headers['X-Mukorob-Input'] -Format $req.Headers['X-Mukorob-Output']
        $Context.Response.Headers.Add('Cache-Control','no-store')
        $Context.Response.Headers.Add('X-Mukorob-Format',$result.Format)
        $Context.Response.ContentType='application/octet-stream'
        $Context.Response.ContentLength64=$result.Bytes.Length
        $Context.Response.OutputStream.Write($result.Bytes,0,$result.Bytes.Length)
    }catch{$Context.Response.StatusCode=422}
    finally{$memory.Dispose();$Context.Response.Close()}
}
