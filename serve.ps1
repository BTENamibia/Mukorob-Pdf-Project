param([int]$Port=8787)
$ErrorActionPreference='Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$prefix="http://127.0.0.1:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Output "Mukorob App local server: $prefix"

function Send-Bytes($ctx,[byte[]]$bytes,$contentType){
  $ctx.Response.ContentType=$contentType
  $ctx.Response.Headers.Add('Cache-Control','no-cache')
  $ctx.Response.ContentLength64=$bytes.Length
  $ctx.Response.OutputStream.Write($bytes,0,$bytes.Length)
  $ctx.Response.Close()
}
function IsLocalOrigin($ctx){
  $origin=$ctx.Request.Headers['Origin']
  return [string]::IsNullOrWhiteSpace($origin) -or $origin.TrimEnd('/') -eq $prefix.TrimEnd('/')
}

$rootFiles=@(
  'index.html','recover.html','manifest.webmanifest','sw.js','VERSION.txt',
  'apple-touch-icon.png','apple-touch-icon-precomposed.png','icon-192.png',
  'icon-512.png','icon-maskable-512.png','mukorob-pdf-logo.jpg'
)
function Test-RuntimePath([string]$path) {
  if ($path -match '[\\:%\x00-\x1f]|\.\.' -or $path -match '(^|/)(\.|(supabase|docs|tests|android|windows|tools)(/|$))') { return $false }
  return $path -in $rootFiles -or $path -match '^(css|js|icons|vendor)/'
}

while ($listener.IsListening) {
  try {
    $ctx=$listener.GetContext()
    $ctx.Response.Headers.Add('X-Content-Type-Options','nosniff')
    $ctx.Response.Headers.Add('X-Frame-Options','DENY')
    $ctx.Response.Headers.Add('Referrer-Policy','no-referrer')
    if(-not (IsLocalOrigin $ctx)){ $ctx.Response.StatusCode=403; $ctx.Response.Close(); continue }
    $path=[Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))

    if ($path -eq 'api/convert') {
      . (Join-Path $root 'office-convert.ps1')
      Send-MukorobConversion $ctx $prefix.TrimEnd('/')
      continue
    }
    if ($path -eq 'api/ready') {
      $ctx.Response.Headers.Add('X-Mukorob-Launch','1')
      Send-Bytes $ctx ([Text.Encoding]::ASCII.GetBytes('ready')) 'text/plain'
      continue
    }
    if ($path -eq 'api/open') {
      $ctx.Response.Headers.Add('Cache-Control','no-store')
      $token=$ctx.Request.Headers['X-Mukorob-Launch']
      if ($ctx.Request.HttpMethod -ne 'POST' -or $token -cnotmatch '^[a-f0-9]{32}$' -or
          [string]::IsNullOrEmpty($token) -or $ctx.Request.Url.Host -ne '127.0.0.1') {
        $ctx.Response.StatusCode=403; $ctx.Response.Close(); continue
      }
      try {
        $ticket=Join-Path (Join-Path $env:LOCALAPPDATA 'Mukorob PDF Launches') ($token+'.ticket')
        if (-not [IO.File]::Exists($ticket)) { throw 'Missing launch request.' }
        if ([IO.File]::GetLastWriteTimeUtc($ticket) -lt [DateTime]::UtcNow.AddMinutes(-30)) {
          [IO.File]::Delete($ticket)
          throw 'Expired launch request.'
        }
        $full=[IO.File]::ReadAllText($ticket)
        [IO.File]::Delete($ticket)
        if ([IO.Path]::GetExtension($full) -ine '.pdf') {throw 'Choose a PDF.'}
        $stream=[IO.File]::OpenRead($full)
        try {
          $ctx.Response.ContentType='application/pdf'
          $ctx.Response.Headers.Add('X-Mukorob-Name',[Uri]::EscapeDataString([IO.Path]::GetFileName($full)))
          $ctx.Response.ContentLength64=$stream.Length
          $stream.CopyTo($ctx.Response.OutputStream)
        } finally { $stream.Dispose() }
      } catch { $ctx.Response.StatusCode=404 }
      $ctx.Response.Close()
      continue
    }
    if ($ctx.Request.HttpMethod -ne 'GET' -and $ctx.Request.HttpMethod -ne 'HEAD') {
      $ctx.Response.StatusCode=405; $ctx.Response.Close(); continue
    }
    # Validate the original path too, before URI normalization removes dot segments.
    $raw=[Uri]::UnescapeDataString(($ctx.Request.RawUrl -split '\?',2)[0].TrimStart('/'))
    if ($path -eq '') { $path='index.html' }
    if (($raw -and -not (Test-RuntimePath $raw)) -or -not (Test-RuntimePath $path)) {
      $ctx.Response.StatusCode=403; $ctx.Response.Close(); continue
    }
    $full=[IO.Path]::GetFullPath((Join-Path $root $path))
    $rootWithSep=$root.TrimEnd([IO.Path]::DirectorySeparatorChar,[IO.Path]::AltDirectorySeparatorChar)+[IO.Path]::DirectorySeparatorChar
    if(-not $full.StartsWith($rootWithSep,[StringComparison]::OrdinalIgnoreCase) -and $full -ne $root){ $ctx.Response.StatusCode=403; $ctx.Response.Close(); continue }
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { $ctx.Response.StatusCode=404; $ctx.Response.Close(); continue }

    $bytes=[IO.File]::ReadAllBytes($full)
    $ext=[IO.Path]::GetExtension($full).ToLowerInvariant()
    $types=@{'.html'='text/html; charset=utf-8';'.js'='text/javascript; charset=utf-8';'.mjs'='text/javascript; charset=utf-8';'.css'='text/css; charset=utf-8';'.json'='application/json';'.webmanifest'='application/manifest+json';'.png'='image/png';'.jpg'='image/jpeg';'.jpeg'='image/jpeg';'.svg'='image/svg+xml';'.ico'='image/x-icon';'.icc'='application/vnd.iccprofile';'.woff2'='font/woff2'}
    $type=if($types.ContainsKey($ext)){$types[$ext]}else{'application/octet-stream'}
    Send-Bytes $ctx $bytes $type
  } catch {
    try { if($ctx){$ctx.Response.StatusCode=500;$ctx.Response.Close()} } catch {}
  }
}
