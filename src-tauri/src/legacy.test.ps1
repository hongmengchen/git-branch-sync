# Pure fixture: do not touch installer registrations, real data or processes.
$ErrorActionPreference='Stop'
$code=Get-Content -Raw -Encoding utf8 "$PSScriptRoot/legacy.ps1"
$body=$code.Substring($code.IndexOf('function Assert-Plain'),$code.IndexOf('function Get-Installed')-$code.IndexOf('function Assert-Plain'))
. ([scriptblock]::Create($body))
$homeRoot=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
$git='git-branch-manager'
function Put-Example($rel,$data){
  $dest=Join-Path $homeRoot $rel
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
  [IO.File]::WriteAllText($dest,$data)
}
function Must-Block($action) {
  try {& $action} catch {return}
  throw 'An incomplete migration was accepted.'
}
Put-Example "$git/settings.json" '{"repos":[{"path":"C:/fixture"}]}'
Must-Block {Test-Transfer $git ''}
Put-Example "v2/$git/settings.json" '{"repos":[]}'
Must-Block {Test-Transfer $git ''}
Put-Example "v2/$git/settings.json" '{"repos":[{"path":"c:/Fixture/"}]}'
Test-Transfer $git (Join-Path $homeRoot 'backup')
if(!(Test-Path -LiteralPath "$homeRoot/backup/$git/settings.json")){throw 'Missing backup'}
Put-Example 'harness-sessions/notes/test.md' 'first'
Put-Example 'v2/harness-sessions/notes/test.md' 'different'
Must-Block {Test-Transfer 'harness-sessions' ''}
Put-Example 'v2/harness-sessions/notes/test.md' 'first'
Test-Transfer 'harness-sessions' ''
Write-Output 'Legacy migration guards passed'
