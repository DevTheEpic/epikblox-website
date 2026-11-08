param([Parameter(Mandatory=$true)][string]$Mesa,[Parameter(Mandatory=$true)][string]$Runtime,[Parameter(Mandatory=$true)][string]$Out)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$evidence=New-Item -ItemType Directory -Force -Path $Out
$dirs=Join-Path $env:RUNNER_TEMP 'dxgi-layouts'
$clean=Join-Path $dirs 'clean'
$wild=Join-Path $dirs 'all-mesa'
$min=Join-Path $dirs 'minimal-mesa'
foreach ($dir in @($clean,$wild,$min)){New-Item -Type Directory -Force -Path $dir | Out-Null}
$runtime=(Resolve-Path -LiteralPath $Runtime).Path
$mesa=(Resolve-Path -LiteralPath $Mesa).Path
$native=(Resolve-Path -LiteralPath native-rust).Path
$binary='EpikBlox.exe'
if((Get-FileHash -LiteralPath (Join-Path $runtime $binary)).Hash -ne '4586ed9ea3cb517be158a4730b246a945170938699f9b06e3a1f16a879657ef7'){throw 'Wrong candidate'}
python native-rust/check-minimal-mesa.py $mesa $runtime (Join-Path $Out 'mesa-dependency-closure.json')
if($LASTEXITCODE){throw 'Minimal WGL deployment failed'}
$closure=Get-Content -Raw -LiteralPath (Join-Path $Out 'mesa-dependency-closure.json') | ConvertFrom-Json
foreach($property in $closure.copied.PSObject.Properties){Copy-Item -LiteralPath (Join-Path $runtime $property.Name) -Destination $min}
Copy-Item "$mesa/*.dll" -Destination $wild
Push-Location $clean
try{
  & cl /nologo /EHsc /std:c++17 /DUNICODE /D_UNICODE "$native/c/desktop_capture.cpp" "$native/check-desktop-module-layout.cpp" /Fe:desktop-check.exe /link d3d11.lib dxgi.lib dwmapi.lib user32.lib gdi32.lib
  if($LASTEXITCODE){throw 'Tiny independent fixture did not compile'}
}finally{Pop-Location}
foreach($dir in @($wild,$min)){Copy-Item -LiteralPath (Join-Path $clean 'desktop-check.exe') -Destination $dir}
$cases=@()
foreach($dir in @($clean,$wild,$min)){
  $name=Split-Path -Leaf $dir
  $log=Join-Path $Out ("component-"+$name+".log")
  Push-Location $dir
  try{
    & .\desktop-check.exe *> $log
    $rc=$LASTEXITCODE
    Get-Content -LiteralPath $log
    $cases+=@([PSCustomObject]@{layout=$name;exitCode=$rc;executableSha256=(Get-FileHash .\desktop-check.exe).Hash})
  }finally{Pop-Location}
}
$cases | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'component-layouts.json')
$cases | Format-Table | Out-Host
