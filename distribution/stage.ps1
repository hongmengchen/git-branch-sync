# Always start in dry-run mode. Use -Submit only with explicit npm owner approval.
param([Parameter(Mandatory)][string]$Folder,[switch]$Submit)
$ErrorActionPreference='Stop'
$registry='https://registry.npmjs.org/'
$base=(Resolve-Path -LiteralPath $Folder).Path
$archives=Get-ChildItem -LiteralPath $base -File -Filter '*.tgz'
if(!$archives){throw 'No reviewed packages'}
foreach($archive in $archives){
 $m=tar.exe -xOf $archive.FullName package/package.json|ConvertFrom-Json
 if($LASTEXITCODE -or $m.name -notmatch '^@hongmengchen/(harness-desk|create-hd-plugin|hd-sdk|skill-stats|git-branch-manager|harness-sessions)$' -or $m.scripts -or $m.license -ne 'MIT' -or $m.version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid package'}
 $repo=$m.name.Split('/')[1]
 if($repo -in 'hd-sdk','create-hd-plugin'){$repo='harness-desk'}
 if($m.repository.url -ne "git+https://github.com/hongmengchen/$repo.git"){throw 'Incorrect package repository'}
 $flags=@('--dry-run')
 if($Submit){$flags=@()}
 npm exec --registry=$registry --ignore-scripts --yes --package=npm@11.21.3 -- npm stage publish $archive.FullName --registry=$registry --ignore-scripts --tag latest --access public @flags
 if($LASTEXITCODE){throw "Staging failed for $($m.name)"}
}
