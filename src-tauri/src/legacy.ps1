# Embedded by HD. Only current-user v1 installers in their original locations.
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$homeRoot=Join-Path ([Environment]::GetFolderPath('UserProfile')) '.config\hmck'
$programs=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs'
$registry='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$products=@{
  'harness-desk'=@('Harness Desk','git-branch-sync','Uninstall Harness Desk.exe')
  'git-branch-manager'=@('Git Branch Manager','git-branch-manager','Uninstall Git Branch Manager.exe')
  'harness-sessions'=@('Harness Sessions','harness-sessions','Uninstall Harness Sessions.exe')
  'skill-stats'=@('Skill Stats','Skill Stats','Uninstall.exe')
}
function Assert-Plain([string]$p) {
  $node=Get-Item -Force -LiteralPath $p
  while($node){
    if($node.Attributes -band [IO.FileAttributes]::ReparsePoint){throw '检测到链接目录，已停止。'}
    if($node.PSIsContainer){$node=$node.Parent}else{$node=$node.Directory}
  }
}
function Get-DataFiles([string]$dir) {
  Assert-Plain $dir
  foreach($item in Get-ChildItem -LiteralPath $dir -Force){
    Assert-Plain $item.FullName
    if($item.PSIsContainer){Get-DataFiles $item.FullName}else{$item}
  }
}
function Test-Transfer([string]$id,[string]$backup) {
  $old=Join-Path $homeRoot $id
  $new=Join-Path $homeRoot "v2\$id"
  if(!(Test-Path -LiteralPath $old)){return}
  Assert-Plain $old
  foreach($file in Get-DataFiles $old){
    $rel=$file.FullName.Substring($old.Length+1)
    $target=Join-Path $new $rel
    if($rel -eq 'settings.json'){
      if($id -eq 'harness-desk'){$target=Join-Path $new 'desktop-v2.json'}
      if(!(Test-Path -LiteralPath $target -PathType Leaf)){throw "请先导入 $id 的设置。"}
      Assert-Plain $target
      $v2=Get-Content -Raw -Encoding UTF8 -LiteralPath $target|ConvertFrom-Json
      $v1=Get-Content -Raw -Encoding UTF8 -LiteralPath $file.FullName|ConvertFrom-Json
      if(!$v1 -or !$v2){throw "请检查 $id 设置。"}
      if($id -eq 'git-branch-manager'){
        $known=@($v2.repos|ForEach-Object {if($_.path){$_.path.Replace('/','\').TrimEnd('\')}})
        $repos=if($v1.path){@($v1)}else{$v1.repos}
        foreach($repo in $repos){
          if(!$repo.path -or $known -notcontains $repo.path.Replace('/','\').TrimEnd('\')){throw '仍有关注仓库没有迁移。'}
        }
      }
    }
    if($id -eq 'skill-stats' -and $rel -eq 'owned-repository.json'){
      if(!(Test-Path -LiteralPath $target -PathType Leaf)){throw '请先迁移 Skill Stats 仓库绑定。'}
      Assert-Plain $target
      if(!(Get-Content -Raw -Encoding UTF8 -LiteralPath $target|ConvertFrom-Json).Repository){throw '请检查技能仓库绑定。'}
    }
    if($rel.StartsWith('notes\', [StringComparison]::OrdinalIgnoreCase)){
      if(!(Test-Path -LiteralPath $target -PathType Leaf)){throw '还有未迁移的会话笔记或附件。'}
      Assert-Plain $target
      if((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $target).Hash){throw '新旧笔记内容不同，请先核对并保留两个版本。'}
    }
    if($backup){
      $dest=Join-Path (Join-Path $backup $id) $rel
      [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
      Assert-Plain ([IO.Path]::GetDirectoryName($dest))
      [IO.File]::Copy($file.FullName,$dest,$false)
      if((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $dest).Hash){throw '配置备份校验失败。'}
    }
  }
}
function Get-Installed {
  $entries=Get-ItemProperty -Path "$registry\*"
  foreach($id in $products.Keys){
    $name,$folder,$exe=$products[$id]
    $dir=Join-Path $programs $folder
    $uninstaller=Join-Path $dir $exe
    $argsText=if($id -eq 'skill-stats'){''}else{' /currentuser'}
    $matchesV1=@($entries|Where-Object {
      $_.DisplayVersion -match '^[01]\.\d+\.\d+$' -and
      ($_.DisplayName -eq $name -or $_.DisplayName -eq "$name $($_.DisplayVersion)") -and
      $_.UninstallString -eq ('"'+$uninstaller+'"'+$argsText)
    })
    if($matchesV1.Count -eq 1 -and (Test-Path -LiteralPath $uninstaller -PathType Leaf)){
      Assert-Plain $uninstaller
      [pscustomobject]@{id=$id;name=$name;version=$matchesV1[0].DisplayVersion;path=$uninstaller}
    }
  }
}
function Invoke-Legacy {
  $id=$env:HD_LEGACY_PRODUCT
  $apps=@(Get-Installed)
  if(!$id){return (ConvertTo-Json -InputObject $apps -Compress)}
  $app=$apps|Where-Object id -eq $id
  if(!$app){throw '没有找到匹配的旧版卸载程序。'}
  $install=[IO.Path]::GetDirectoryName($app.path)+'\'
  if(Get-Process|Where-Object {$_.Path -and $_.Path.StartsWith($install,[StringComparison]::OrdinalIgnoreCase)}){throw '请先从托盘退出旧版及其后台任务。'}
  $scope=if($id -eq 'harness-desk'){$products.Keys}else{@($id)}
  foreach($item in $scope){Test-Transfer $item ''}
  Assert-Plain $homeRoot
  if($env:HD_LEGACY_MODE -eq 'verify'){return (ConvertTo-Json -InputObject '核验通过。卸载前会再次检查，并逐个校验备份文件。' -Compress)}
  if($env:HD_LEGACY_MODE -ne 'remove'){throw '请先在新版内确认。'}
  $backup=Join-Path $homeRoot ('v1-backup-'+[guid]::NewGuid().ToString('N'))
  [void][IO.Directory]::CreateDirectory($backup)
  foreach($item in $scope){Test-Transfer $item $backup}
  $options=@{FilePath=$app.path;PassThru=$true;Wait=$true}
  if($id -ne 'skill-stats'){$options.ArgumentList='/currentuser'}
  $p=Start-Process @options
  if($p.ExitCode -ne 0 -or (Get-Installed|Where-Object id -eq $id) -or (Test-Path -LiteralPath $app.path)){throw "卸载已取消或未完成。备份保留在 $backup"}
  return (ConvertTo-Json -InputObject "卸载已完成。原配置保留，备份位于 $backup" -Compress)
}
try {Invoke-Legacy} catch {[Console]::Error.WriteLine($_.Exception.Message);exit 1}
