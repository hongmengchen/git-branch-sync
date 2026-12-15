# Install only the reviewed tarballs, in a fresh global prefix. -Published additionally
# checks registry bytes, channel and direct npx resolution on a clean Windows runner.
param([Parameter(Mandatory)][string]$Folder,[switch]$Published)
$ErrorActionPreference='Stop'
$files=@(Get-ChildItem -LiteralPath $Folder -File -Filter '*.tgz')
if(!$files){throw 'No packages'}
$work=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $work|Out-Null
$env:HOME=$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA=$work
$env:NPM_CONFIG_USERCONFIG=Join-Path $work '.npmrc'
$env:NPM_CONFIG_REGISTRY='https://registry.npmjs.org/'
$env:NPM_CONFIG_IGNORE_SCRIPTS='true'
$env:NPM_CONFIG_AUDIT=$env:NPM_CONFIG_FUND='false'
$env:NODE_AUTH_TOKEN=$env:NPM_TOKEN=$null
$prefix=Join-Path $work 'prefix'
Push-Location $work
try {
  foreach($file in $files){
    $m=tar.exe -xOf $file.FullName package/package.json | ConvertFrom-Json
    if($LASTEXITCODE -or $m.name -cnotmatch '^@hongmengchen/(harness-desk|hd-sdk|create-hd-plugin|git-branch-manager|harness-sessions|skill-stats)$' -or $m.scripts -or $m.version -notmatch '^\d+\.\d+\.\d+(-beta\.\d+)?$'){throw 'Invalid package'}
    $spec=$file.FullName
    if($Published){
      $spec="$($m.name)@$($m.version)"
      $tag=if($m.version.Contains('-beta.')){'beta'}else{'latest'}
      $actual=npm view "$($m.name)@$tag" version --prefer-online
      if($LASTEXITCODE -or $actual -ne $m.version){throw "Unexpected tag for $spec"}
      $packed=npm pack $spec --prefer-online --json | ConvertFrom-Json
      if($LASTEXITCODE -or (Get-FileHash $packed.filename).Hash -ne (Get-FileHash $file.FullName).Hash){throw "Registry digest mismatch for $spec"}
    }
    npm install -g --prefix $prefix $spec --loglevel error | Out-Null
    if($LASTEXITCODE){throw "Global install $spec"}
    if($m.name -eq '@hongmengchen/hd-sdk'){
      node -e "if(typeof require(process.argv[1]).defineTerminal!=='function')process.exit(1)" (Join-Path $prefix "node_modules/$($m.name)")
      if($LASTEXITCODE){throw 'SDK import'}
    }else{
      $bin=$m.bin.psobject.Properties.Name|Select-Object -First 1
      if($bin -notin 'hd','git-branch-manager','harness-sessions','skill-stats','create-hd-plugin'){throw 'Unknown binary'}
      $answer=& (Join-Path $prefix "$bin.cmd") --version --json
      if($LASTEXITCODE -or $answer -notmatch [regex]::Escape($m.version)){throw "Global entry $bin"}
      if($Published){
        $answer=npx --yes "--package=$spec" $bin --version --json
        if($LASTEXITCODE -or $answer -notmatch [regex]::Escape($m.version)){throw "npx $spec"}
      }
    }
    "$($m.name) $($m.version) global install passed (registry readback = $Published)"
  }
}finally{Pop-Location}
