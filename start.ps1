# Use Windows PowerShell 5.1 or PowerShell 7. No global PATH changes.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$Source,
  [ValidateSet("auto","host","local","light")][string]$Vision = "auto",
  [string]$Out, [string]$Holder, [string]$ModelsDir, [int]$Port = 8765,
  [switch]$New, [switch]$SkipVideos, [switch]$FinishReview,
  [switch]$AllowPartial, [switch]$BuildOnly
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
if (-not (Test-Path -LiteralPath $Source -PathType Container)) { throw "Album folder not found." }
$env:PYTHONUTF8 = "1"
$env:PYTHONUNBUFFERED = "1"
$base = Join-Path $env:LOCALAPPDATA "TravelJimao"
$runtime = Join-Path $base "runtime"
function Find-MuseumPython {
  $candidates = @()
  foreach ($name in @("python.exe","python3.exe","py.exe")) {
    $app = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($app -and $app.Source -notmatch '\\WindowsApps\\') { $candidates += $app.Source }
  }
  if (Test-Path -LiteralPath $runtime) {
    $candidates += @(Get-ChildItem -Path "$runtime\cpython-3.12*\python.exe" -File | Select-Object -ExpandProperty FullName)
  }
  foreach ($exe in $candidates) {
    try {
      $ok = & $exe -I -B -c "import sys,venv,ensurepip; print(int(sys.version_info >= (3,10) and sys.maxsize > 2**32))" 2>$null
      if ($LASTEXITCODE -eq 0 -and $ok -eq "1") { return $exe }
    } catch { continue }
  }
}
$python = Find-MuseumPython
if (-not $python) {
  if (-not [Environment]::Is64BitOperatingSystem) { throw "Use a 64-bit computer." }
  Write-Host "Installing private Python 3.12 under $base ..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  New-Item -ItemType Directory -Force -Path $base | Out-Null
  $wheel = Join-Path $base ("uv-" + [guid]::NewGuid().ToString() + ".zip")
  $uv = Join-Path $base "uv-0.10.12.exe"
  $url = "https://files.pythonhosted.org/packages/b5/9c/1954092ce17c00a8c299d39f8121e4c8d60f22a69c103f34d8b8dc68444d/uv-0.10.12-py3-none-win_amd64.whl"
  try {
    Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $wheel -TimeoutSec 150
    if ((Get-FileHash -LiteralPath $wheel -Algorithm SHA256).Hash -ne "76EBE11572409DFBE20EC25A823F9BC8781400ECE5356AA33EC44903AF7EC316") {
      throw "uv package checksum failed"
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($wheel)
    try {
      [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry("uv-0.10.12.data/scripts/uv.exe"),$uv,$true)
    } finally { $zip.Dispose() }
    & $uv python install 3.12 --install-dir $runtime --no-config --no-bin --no-registry
    if ($LASTEXITCODE -ne 0) { throw "uv python install failed" }
  } catch { throw "Install 64-bit Python 3.12 from python.org and retry. $($_.Exception.Message)" }
  finally { if (Test-Path -LiteralPath $wheel) { Remove-Item -LiteralPath $wheel } }
  $python = Find-MuseumPython
  if (-not $python) { throw "Python 3.12 installation could not be verified." }
}
$cli = @("-B",(Join-Path $PSScriptRoot "scripts\start.py"),"--source",$Source,"--install-deps","--port",$Port,"--vision",$Vision)
if ($Out) { $cli += @("--out",$Out) }
if ($Holder) { $cli += @("--holder",$Holder) }
if ($ModelsDir) { $cli += @("--models-dir",$ModelsDir) }
if ($New) { $cli += "--new" }
if ($SkipVideos) { $cli += "--skip-videos" }
if ($FinishReview) { $cli += "--finish-review" }
if ($AllowPartial) { $cli += "--allow-partial" }
if ($BuildOnly) { $cli += "--build-only" }
& $python @cli
exit $LASTEXITCODE
