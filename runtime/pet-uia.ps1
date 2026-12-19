# Read only explicit current-thread identifiers from one verified window's
# accessibility tree. Never return page text or arbitrary accessible values.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
$selectedCondition = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.SelectionItemPattern]::IsSelectedProperty, $true)

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $seq = 0
  $answer = $null
  try {
    $request = ConvertFrom-Json -InputObject $line
    if ($request.seq -isnot [int] -and $request.seq -isnot [long]) { throw 'invalid sequence' }
    $seq = $request.seq
    if ($request.window -notmatch '^0x[0-9a-f]{1,15}$' -or
        $request.pid -isnot [int] -and $request.pid -isnot [long] -or $request.pid -le 0) { throw 'invalid window' }
    $handle = [IntPtr]::new([Convert]::ToInt64($request.window.Substring(2), 16))
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    if ($null -eq $root -or $root.Current.ProcessId -ne $request.pid) { throw 'window changed' }

    $ids = New-Object 'System.Collections.Generic.HashSet[string]'
    $selected = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $selectedCondition)
    if ($selected.Count -le 64) {
      foreach ($node in $selected) {
        if ($node.Current.IsOffscreen) { continue }
        $automationId = $node.Current.AutomationId
        if ($automationId -match "^(?:thread[-/:]|conversation[-/:]|codex://threads/|/local/)($uuid)$") {
          [void]$ids.Add($Matches[1].ToLowerInvariant())
        }
      }
    }
    if ($ids.Count -eq 1) { $answer = @($ids)[0] }
  } catch { $answer = $null }
  [Console]::Out.WriteLine((@{seq=$seq; id=$answer} | ConvertTo-Json -Compress))
}
