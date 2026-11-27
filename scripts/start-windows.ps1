$env:PYTHONUTF8 = '1'
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
Write-Host "MyTradingPolicy - Windows ($env:PROCESSOR_ARCHITECTURE)"

function Confirm-Install($message) {
    if ((Read-Host "$message [y/N]") -notin @('y', 'yes')) {
        Write-Host 'Cancelled.'
        exit 0
    }
}

$uv = (Get-Command uv.exe -ErrorAction SilentlyContinue).Source
if (!$uv) {
    $uv = Join-Path $PWD '.cache\launcher\bin\uv.exe'
    if (!(Test-Path -LiteralPath $uv)) {
        Confirm-Install 'Missing uv. Download it from Astral to the project cache?'
        $dir = New-Item -Force -ItemType Directory '.cache\launcher'
        $installer = Join-Path $dir.FullName 'install-uv.ps1'
        Invoke-WebRequest -UseBasicParsing 'https://astral.sh/uv/0.13.5/install.ps1' -OutFile $installer
        $env:UV_UNMANAGED_INSTALL = Split-Path $uv
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
    }
}

$python = & $uv python find --no-python-downloads 3.12
if ($LASTEXITCODE) {
    Confirm-Install 'Missing Python 3.12. Install it with uv?'
    & $uv python install 3.12
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $python = & $uv python find --no-python-downloads 3.12
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
& $python scripts/launch.py $uv @args
exit $LASTEXITCODE
