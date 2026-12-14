param([Parameter(Mandatory = $true)][string]$Fixture)
$ErrorActionPreference = 'Stop'
$boneworkVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
$boneworkPackage = (Resolve-Path "dist/Bonework-$boneworkVersion-portable.exe").Path
$boneworkFixture = (Resolve-Path -LiteralPath $Fixture).Path
$boneworkName = [IO.Path]::GetFileNameWithoutExtension($boneworkFixture)
$boneworkOwned = New-Object 'System.Collections.Generic.HashSet[int]'
$boneworkProcess = Start-Process -FilePath $boneworkPackage -ArgumentList ('"' + $boneworkFixture + '"') -WindowStyle Hidden -PassThru
[void]$boneworkOwned.Add($boneworkProcess.Id)
$boneworkExpectedTitle = $boneworkName + ' ' + [char]0x2014 + ' Bonework'
$boneworkObservedTitle = $null
try {
  $boneworkDeadline = (Get-Date).AddSeconds(55)
  while ((Get-Date) -lt $boneworkDeadline) {
    $boneworkRows = @(Get-CimInstance Win32_Process -Filter "Name = 'Bonework.exe' OR Name = 'Bonework-$boneworkVersion-portable.exe'")
    for ($boneworkPass = 0; $boneworkPass -lt 4; $boneworkPass++) {
      foreach ($row in $boneworkRows) {
        if ($boneworkOwned.Contains([int]$row.ParentProcessId)) { [void]$boneworkOwned.Add([int]$row.ProcessId) }
      }
    }
    $boneworkWindow = Get-Process -ErrorAction SilentlyContinue | Where-Object { $boneworkOwned.Contains($_.Id) -and $_.MainWindowTitle -eq $boneworkExpectedTitle } | Select-Object -First 1
    if ($boneworkWindow) { $boneworkObservedTitle = $boneworkWindow.MainWindowTitle; break }
    Start-Sleep -Milliseconds 500
  }
  if (!$boneworkObservedTitle) { throw 'Portable executable did not open the fixture window in time.' }
  $boneworkReport = [ordered]@{
    version = $boneworkVersion; package = $boneworkPackage
    bytes = (Get-Item -LiteralPath $boneworkPackage).Length
    sha256 = (Get-FileHash -LiteralPath $boneworkPackage -Algorithm SHA256).Hash
    portableWindowTitle = $boneworkObservedTitle
    packagedExportSmoke = (Get-Content "work/smoke-export-$boneworkVersion.json" -Raw | ConvertFrom-Json)
  }
  $boneworkReport | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "work/release-$boneworkVersion.json" -Encoding UTF8
  $boneworkReport | ConvertTo-Json -Depth 5
} finally {
  Get-Process -ErrorAction SilentlyContinue | Where-Object { $boneworkOwned.Contains($_.Id) -and $_.MainWindowHandle -ne 0 } | ForEach-Object { [void]$_.CloseMainWindow() }
  Start-Sleep -Milliseconds 1000
  Get-Process -ErrorAction SilentlyContinue | Where-Object { $boneworkOwned.Contains($_.Id) } | Stop-Process -ErrorAction SilentlyContinue
}
