# Run only after verifying the NSIS installer digest. Never execute the installer here.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
$exe=(Resolve-Path -LiteralPath $Installer).Path
$seven=(Get-Command 7z.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$dir=(New-Item -ItemType Directory -Path $Destination).FullName
$archive=Join-Path $dir 'app-64.7z'
try {
  & $seven e -y "-o$dir" $exe '$PLUGINSDIR\app-64.7z' | Out-Null
  if($LASTEXITCODE -or !(Test-Path -LiteralPath $archive -PathType Leaf)){throw 'Missing NSIS x64 payload'}
  & $seven x -y "-o$dir" $archive 'resources\runtime\hd.cjs' 'resources\hd.cmd' | Out-Null
  if($LASTEXITCODE){throw 'Could not read the desktop CLI'}
  $cli=Join-Path $dir 'resources\runtime\hd.cjs'
  Write-Host "Desktop CLI SHA256 $((Get-FileHash -LiteralPath $cli).Hash)"
}finally{
  if(Test-Path -LiteralPath $archive -PathType Leaf){Remove-Item -LiteralPath $archive}
}
