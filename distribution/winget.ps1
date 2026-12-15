param([Parameter(Mandatory)][string]$File,[switch]$Submit)
$ErrorActionPreference='Stop'
$manifest=(Resolve-Path -LiteralPath $File).Path
winget validate --manifest $manifest --disable-interactivity
if($LASTEXITCODE){throw "WinGet validation failed"}
if(!$Submit){return}
$relative=$manifest.Substring($manifest.LastIndexOf('manifests\')).Replace('\','/')
if($relative -notmatch '^manifests/h/hongmengchen/([a-zA-Z]+)/(\d+\.\d+\.\d+)/hongmengchen\.\1\.yaml$'){throw 'Unexpected package path'}
$branch="winget/$($Matches[1])-$($Matches[2])"
$title="New version: hongmengchen.$($Matches[1]) version $($Matches[2])"
$fork=gh api repos/hongmengchen/winget-pkgs --jq '.parent.full_name'
if($fork -ne 'microsoft/winget-pkgs'){throw 'Expected your own fork of microsoft/winget-pkgs'}
$sha=gh api repos/microsoft/winget-pkgs/git/ref/heads/master --jq '.object.sha'
if($LASTEXITCODE){throw 'Cannot resolve upstream'}
gh api -X POST repos/hongmengchen/winget-pkgs/git/refs -f "ref=refs/heads/$branch" -f "sha=$sha" |Out-Null
if($LASTEXITCODE){throw 'Branch creation failed'}
$payload=[Convert]::ToBase64String([IO.File]::ReadAllBytes($manifest))
gh api -X PUT "repos/hongmengchen/winget-pkgs/contents/$relative" -f "message=$title" -f "branch=$branch" -f "content=$payload" |Out-Null
if($LASTEXITCODE){throw 'Manifest upload failed'}
gh pr create -R microsoft/winget-pkgs --head "hongmengchen:$branch" --base master --title $title --body "Validated Windows x64 user installer manifest for $title."
if($LASTEXITCODE){throw 'PR creation failed'}
