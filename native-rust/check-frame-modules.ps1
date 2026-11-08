param([Parameter(Mandatory=$true)][int]$FixtureProcessId,
      [Parameter(Mandatory=$true)][string]$Runtime,
      [Parameter(Mandatory=$true)][string]$OutputPath)
$ErrorActionPreference='Stop'
$process=Get-Process -Id $FixtureProcessId
$expected=(Resolve-Path -LiteralPath (Join-Path $Runtime 'EpikBlox.exe')).Path
if ($process.Path -ne $expected -or (Get-FileHash -LiteralPath $expected).Hash -ne '4586ed9ea3cb517be158a4730b246a945170938699f9b06e3a1f16a879657ef7') { throw 'Refusing unexpected fixture executable.' }
$listed=@($process.Modules | Where-Object { $_.ModuleName -match '^(dx|d3d|dwm|opengl|lib(gl|egl|gcc|stdc|gallium|llvm|winpthread)|llvm|mesa|vulkan|vk_|dcomp|gdi32|user32|bcrypt|chrome_elf|libcef)' } | ForEach-Object {
  $path=$_.FileName
  $parent=Split-Path -Parent $path
  $location=if ($parent -ieq $Runtime) { 'test_runtime' } elseif ($path.StartsWith($env:windir,[StringComparison]::OrdinalIgnoreCase)) { 'windows' } else { 'other' }
  [PSCustomObject]@{name=$_.ModuleName; location=$location; file=$path; version=$_.FileVersionInfo.FileVersion}
})
[PSCustomObject]@{pid=$FixtureProcessId; utc=(Get-Date).ToUniversalTime().ToString('o'); modules=$listed} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $OutputPath -Encoding utf8
