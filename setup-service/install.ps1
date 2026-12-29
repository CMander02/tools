$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'install.py'
foreach ($executable in 'python', 'python3', 'py') {
    $command = Get-Command $executable -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) { continue }
    $options = @()
    if ($executable -eq 'py') { $options = @('-3') }
    & $command @options -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>$null
    if ($LASTEXITCODE -eq 0) {
        & $command @options $scriptPath @args
        exit $LASTEXITCODE
    }
}
[Console]::Error.WriteLine('Python 3.9+ was not found on PATH.')
exit 1
