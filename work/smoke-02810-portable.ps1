$ErrorActionPreference = 'Stop'
$packagePath = (Resolve-Path 'dist/Bonework-0.28.10-portable.exe').Path
$fixturePath = (Get-Content 'work/smoke-02810-packaged.json' -Raw | ConvertFrom-Json).fixture
$owned = New-Object 'System.Collections.Generic.HashSet[int]'
$process = Start-Process -FilePath $packagePath -ArgumentList ('"' + $fixturePath + '"') -WindowStyle Hidden -PassThru
[void]$owned.Add($process.Id)
$expectedTitle = 'rig ' + [char]0x2014 + ' Bonework'
$observedTitle = $null
try {
  $deadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $deadline) {
    $rows = @(Get-CimInstance Win32_Process -Filter "Name = 'Bonework.exe' OR Name = 'Bonework-0.28.10-portable.exe'")
    for ($pass = 0; $pass -lt 4; $pass++) {
      foreach ($row in $rows) {
        if ($owned.Contains([int]$row.ParentProcessId)) { [void]$owned.Add([int]$row.ProcessId) }
      }
    }
    $window = Get-Process -ErrorAction SilentlyContinue | Where-Object { $owned.Contains($_.Id) -and $_.MainWindowTitle -eq $expectedTitle } | Select-Object -First 1
    if ($window) { $observedTitle = $window.MainWindowTitle; break }
    Start-Sleep -Milliseconds 500
  }
  if (!$observedTitle) { throw 'Portable executable did not open the fixture window in time.' }
  $report = [ordered]@{
    version = '0.28.10'; package = $packagePath; bytes = (Get-Item -LiteralPath $packagePath).Length
    sha256 = (Get-FileHash -LiteralPath $packagePath -Algorithm SHA256).Hash
    portableWindowTitle = $observedTitle
    packagedGraphToolbarSmoke = (Get-Content 'work/smoke-02810-packaged.json' -Raw | ConvertFrom-Json)
  }
  $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath 'work/release-0.28.10.json' -Encoding UTF8
  $report | ConvertTo-Json -Depth 5
} finally {
  Get-Process -ErrorAction SilentlyContinue | Where-Object { $owned.Contains($_.Id) -and $_.MainWindowHandle -ne 0 } | ForEach-Object { [void]$_.CloseMainWindow() }
  Start-Sleep -Milliseconds 1000
  Get-Process -ErrorAction SilentlyContinue | Where-Object { $owned.Contains($_.Id) } | Stop-Process -ErrorAction SilentlyContinue
}



