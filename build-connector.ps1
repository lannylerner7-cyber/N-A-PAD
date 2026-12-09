param([string]$Output = (Join-Path $PSScriptRoot 'NA-Pad-Connect.exe'))
$ErrorActionPreference='Stop'
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $compiler)) { $compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
$source=(Get-Item -LiteralPath (Join-Path $PSScriptRoot 'PadConnector.cs')).FullName
$destination=[IO.Path]::GetFullPath($Output)
& $compiler /nologo /optimize+ /platform:anycpu /target:exe "/out:$destination" $source
if($LASTEXITCODE -ne 0) { throw 'Windows connector compilation failed.' }
$config=Join-Path $PSScriptRoot 'NA-Pad-Connect.exe.config'
if ([IO.Path]::GetFullPath($config) -ne "$destination.config") {
    Copy-Item -LiteralPath $config -Destination "$destination.config" -Force
}
