param([string]$Packages,[string]$Output)
$ErrorActionPreference='Stop'
$Packages=(Resolve-Path $Packages).Path
New-Item -ItemType Directory -Force -Path $Output|Out-Null
$Output=(Resolve-Path $Output).Path
$work=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $work|Out-Null
$env:NPM_CONFIG_USERCONFIG=Join-Path $work '.npmrc'
$env:NPM_CONFIG_REGISTRY='https://registry.npmjs.org/'
$env:NPM_CONFIG_AUDIT='false'
$env:NPM_CONFIG_FUND='false'
$env:HOME=$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA=$work
$env:CODEX_HOME=Join-Path $work '.codex'
$env:CLAUDE_CONFIG_DIR=Join-Path $work '.claude'
$env:GEMINI_CLI_HOME=$work
$env:NODE_AUTH_TOKEN=$env:NPM_TOKEN=$null
foreach($p in Get-ChildItem $Packages -Directory){
  $m=Get-Content (Join-Path $p.FullName 'package.json') -Raw | ConvertFrom-Json
  if($m.name -ne "@hongmengchen/$($p.Name)" -or $m.license -ne 'MIT' -or $m.scripts){throw 'Unexpected metadata'}
  Push-Location $p.FullName
  try {
    $obj=npm pack --ignore-scripts --json --pack-destination $Output |ConvertFrom-Json
    if($LASTEXITCODE){throw 'pack'}
    $file=Join-Path $Output $obj.filename
    foreach($e in $obj.files){
      if($e.path -notin ($m.files+@('README.md','package.json')) -or $e.path -match '(?i)(\.npmrc|\.env|\.pem|\.key|\.pfx|node_modules|\.git/)'){throw "Forbidden file $($e.path)"}
    }
    if($p.Name -eq 'harness-desk'){
      $desktop=Join-Path $p.FullName '../../portable/resources/runtime/hd.cjs'
      tar.exe -xf $file -C $work package/runtime/hd.cjs
      if($LASTEXITCODE){throw 'Missing npm CLI'}
      $sha=(Get-FileHash -LiteralPath $desktop).Hash
      if((Get-FileHash -LiteralPath (Join-Path $work 'package/runtime/hd.cjs')).Hash -ne $sha){throw 'npm and desktop CLI differ'}
      "Verified packed CLI against the desktop installer $sha"
    }
    # npm rejects already-published versions even with --dry-run. A retry may
    # reuse that version only when the exact bytes match the registry.
    $url='https://registry.npmjs.org/'+[Uri]::EscapeDataString($m.name)+'/'+$m.version
    $existing=Invoke-RestMethod -Uri $url -SkipHttpErrorCheck -StatusCodeVariable status
    if($status -eq 404){
      npm publish $file --dry-run --ignore-scripts --access public --tag dry-run --loglevel error |Out-Null
      if($LASTEXITCODE){throw "publish dry-run $file"}
    }elseif($status -ne 200 -or !$obj.integrity -or $existing.dist.integrity -cne $obj.integrity){
      throw "Unexpected registry response or different contents for $($m.name)@$($m.version)"
    }
  }finally{Pop-Location}
  Push-Location $work
  try{
    npm install --prefix $work --ignore-scripts --no-package-lock --loglevel error $file | Out-Null
    if($LASTEXITCODE){throw 'clean install'}
    $module=Join-Path $work "node_modules/$($m.name)"
    if($p.Name -eq 'harness-sessions'){
      node -e "require('@hongmengchen/harness-sessions/electron/harness-history.cjs').createHarnessHistory()"
      if($LASTEXITCODE){throw 'Missing session history module in npm package'}
      node -e "const root='@hongmengchen/harness-sessions/'; if(require(root+'plugin.json').methods?.includes('codex-hooks')) require('node:assert/strict').equal(typeof require(root+'electron/codex-hook-settings.cjs').manageHooks,'function')"
      if($LASTEXITCODE){throw 'Missing session hook manager in npm package'}
      # Start the same backend as the CLI, then read an empty fixture note.
      # This also loads the bundled Markdown parser without touching real notes.
      node -e "const path=require('node:path'),root=process.argv[1],manifest=require(path.join(root,'plugin.json')); (async()=>{const h={}; await require(path.join(root,'electron/backend.cjs')).start({dir:path.join(process.cwd(),'backend-probe'),emit(){},handle:(name,fn)=>h[name]=fn}); if(manifest.methods.includes('notebook')){const note=await h.notebook(null,'get',{provider:'codex',id:'fixture'});if(note.body!==''||!Array.isArray(note.items))throw Error('Invalid fixture note')} if(manifest.methods.includes('antigravity-hooks')&&typeof require(path.join(root,'electron/antigravity-hook.cjs')).manage!=='function')throw Error('Missing Antigravity hook')})().catch(e=>{console.error(e);process.exitCode=1})" $module
      if($LASTEXITCODE){throw 'Session backend or notebook failed to start from npm package'}
      if([version]($m.version -split '-')[0] -ge [version]'1.10.1'){
        $notices=Join-Path $module 'third-party-licenses'
        if(!(Test-Path $notices) -or !(Get-ChildItem -LiteralPath $notices -Filter 'parser--unified--*.txt')){throw 'Markdown parser licenses missing from npm package'}
      }
    }
    if($p.Name -eq 'git-branch-manager'){
      # Starting the shared backend catches missing transitive modules that
      # --version alone never loads. The profile is isolated above.
      node -e "const path=require('node:path'),root=process.argv[1],manifest=require(path.join(root,'plugin.json')); (async()=>{const h={};await require(path.join(root,'electron/backend.cjs')).start({dir:path.join(process.cwd(),'branch-probe'),cache:path.join(process.cwd(),'branch-cache'),legacy:path.join(process.cwd(),'missing-legacy.json'),emit(){},handle:(name,fn)=>h[name]=fn});const result=await h.initial(null,'terminal');if(!Array.isArray(result.config.repos))throw Error('Invalid repository list');if(manifest.methods.includes('repo-logos')&&!Array.isArray(await h['repo-logos']()))throw Error('Invalid logo list')})().catch(e=>{console.error(e);process.exitCode=1})" $module
      if($LASTEXITCODE){throw 'Branch backend failed to start from npm package'}
    }
    if($p.Name -eq 'hd-sdk'){
      node -e "const x=require('@hongmengchen/hd-sdk');if(x.defineTerminal({id:'local-test',name:'Git',command:'git'}).protocol!==1)process.exit(1)"
    }else{
      $bin=$m.bin.psobject.Properties.Name|Select-Object -First 1
      $answer=npx --offline --no-install $bin --version --json
      if($LASTEXITCODE -or $answer -notmatch [regex]::Escape($m.version)){throw "version $answer"}
      if($p.Name -eq 'harness-sessions'){
        $result=npx --offline --no-install $bin list --json | ConvertFrom-Json
        if($LASTEXITCODE -or !$result.PSObject.Properties['sessions']){throw 'Session CLI list failed from npm package'}
      }
      if($p.Name -eq 'git-branch-manager'){
        $result=npx --offline --no-install $bin repos --json | ConvertFrom-Json -NoEnumerate
        if($LASTEXITCODE -or $result -isnot [array]){throw 'Branch CLI repos failed from npm package'}
      }
      if($bin -eq 'create-hd-plugin'){
        npx --offline --no-install $bin local-test|Out-Null
        if(!(Test-Path 'local-test/plugin.json')){throw 'template'}
      }
    }
    if($LASTEXITCODE){throw 'installed entry'}
    "$($m.name) $($m.version) $($obj.size) bytes PASS"
  }finally{Pop-Location}
}
