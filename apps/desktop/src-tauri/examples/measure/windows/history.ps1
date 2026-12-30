# Tells which of the given test texts are in the Windows clipboard history.
# Prints only true or false for each, never the items themselves.
param([string[]]$Texts)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.ApplicationModel.DataTransfer.Clipboard, Windows.ApplicationModel.DataTransfer, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-Operation($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $null = $task.Wait(5000)
  $task.Result
}
$history = Wait-Operation ([Windows.ApplicationModel.DataTransfer.Clipboard]::GetHistoryItemsAsync()) ([Windows.ApplicationModel.DataTransfer.ClipboardHistoryItemsResult])
$found = @{}
foreach ($item in $history.Items) {
  if ($item.Content.Contains('Text')) {
    $text = Wait-Operation ($item.Content.GetTextAsync()) ([string])
    foreach ($wanted in $Texts) { if ($text -eq $wanted) { $found[$wanted] = $true } }
  }
}
$answer = [ordered]@{ status = "$($history.Status)"; items = $history.Items.Count }
foreach ($wanted in $Texts) { $answer[$wanted] = [bool]$found[$wanted] }
$answer | ConvertTo-Json -Compress
