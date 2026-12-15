param([Parameter(Mandatory)][string]$Repo)
$ErrorActionPreference='Stop'
if($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true' -or !$IsWindows){throw 'Disposable hosted Windows only'}
$previous=@{'harness-desk'='1.1.1';'git-branch-manager'='1.1.1';'harness-sessions'='1.1.0';'skill-stats'='0.3.0'}
$name=@{'harness-desk'='Harness Desk';'git-branch-manager'='Git Branch Manager';'harness-sessions'='Harness Sessions';'skill-stats'='skill-stats'}[$Repo]
$latest=gh api "repos/hongmengchen/$Repo/releases/latest" --jq .tag_name
if(!$latest -or !$name){throw 'Unknown project'}
function Read-Tree([int]$RootId){
  $procs=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime
  $family=@($RootId)
  do{
    $new=@($procs|Where-Object { $_.ParentProcessId -in $family -and $_.ProcessId -notin $family }|ForEach-Object ProcessId)
    $family+=$new
  }while($new.Count)
  @($procs|Where-Object ProcessId -in $family)
}
# Detect the first app-sized top-level window even on a hidden desktop.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WindowProbe {
  delegate bool Visitor(IntPtr h, IntPtr arg);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visitor v, IntPtr arg);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect bounds);
  struct Rect { public int L,T,R,B; }
  public static bool Found(uint pid) {
    bool found=false;
    EnumWindows((h,arg)=>{
      uint owner;
      Rect r;
      GetWindowThreadProcessId(h,out owner);
      if(owner==pid && GetWindowRect(h,out r) && r.R-r.L>=480 && r.B-r.T>=320)
        found=true;
      return !found;
    },IntPtr.Zero);
    return found;
  }
}
'@
foreach($tag in @("v$($previous[$Repo])",$latest)){
  $rel=gh api "repos/hongmengchen/$Repo/releases/tags/$tag"|ConvertFrom-Json
  $file=$rel.assets|Where-Object name -like '*-Setup-*.exe'
  gh release download $tag --repo "hongmengchen/$Repo" --pattern $file.name --dir $env:RUNNER_TEMP
  $installer=Join-Path $env:RUNNER_TEMP $file.name
  if("sha256:$((Get-FileHash $installer).Hash)" -ne $file.digest){throw 'Bad installer'}
  $p=Start-Process $installer -ArgumentList '/S' -PassThru -Wait -WindowStyle Hidden
  if($p.ExitCode){throw 'Installer failed'}
  $binary=Get-ChildItem "$env:LOCALAPPDATA\Programs" -Filter "$name.exe" -Recurse|Select-Object -First 1
  if(!$binary){throw 'App missing'}
  $installed=(Get-ChildItem $binary.DirectoryName -File -Recurse|Measure-Object -Property Length -Sum).Sum
  $sw=[Diagnostics.Stopwatch]::StartNew()
  $app=Start-Process $binary.FullName -PassThru -WindowStyle Hidden
  do{
    Start-Sleep -Milliseconds 50
    $app.Refresh()
    if($app.HasExited){throw 'Early exit'}
    $found=[WindowProbe]::Found($app.Id)
  }until($found -or $sw.ElapsedMilliseconds -gt 30000)
  if(!$found){throw 'No application window created in 30 seconds'}
  $ms=$sw.ElapsedMilliseconds
  Start-Sleep 10
  $tree=Read-Tree $app.Id
  $rss=($tree|Measure-Object -Property WorkingSetSize -Sum).Sum
  $row=[ordered]@{repo=$Repo;tag=$tag;downloadBytes=$file.size;installedBytes=$installed;firstWindowMs=$ms;rssBytes=$rss;processes=$tree.Count}
  Write-Host ($row | ConvertTo-Json -Compress)
  ($row|ConvertTo-Json -Compress) | Add-Content $env:GITHUB_STEP_SUMMARY
  taskkill.exe /pid $app.Id /T /F | Out-Null
  Start-Sleep 4
  $uninstall=Get-ChildItem $binary.DirectoryName -Filter 'Uninstall*.exe' | Select-Object -First 1
  if(!$uninstall){throw 'No uninstaller'}
  Start-Process $uninstall.FullName -ArgumentList '/S' -WindowStyle Hidden -Wait
  Start-Sleep 6
  if(Test-Path $binary.FullName){throw 'Uninstall failed'}
}
