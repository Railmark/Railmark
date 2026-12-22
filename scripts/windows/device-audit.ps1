<#
.SYNOPSIS
  Real-device Windows 10/11 verification & evidence collector for Railmark candidate builds.
  Complements scripts/windows/smoke.ps1 by exercising real NTFS Git for Windows, real previous-version
  upgrade + downgrade rejection, LockFileEx single-instance ownership, and WebView2 missing gate.
.NOTES
  Run under a disposable standard Windows user account. Never modifies existing user profiles.
  SmartScreen precondition: downloaded or unsigned candidate installers in an isolated test VM may carry
  an NTFS Zone.Identifier (Mark-of-the-Web) stream that blocks silent /S execution; this script detects
  and clears Zone.Identifier via Unblock-File before invoking setup executables.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$CandidateDir,
  [string]$PreviousSetup = '',
  [string]$AuditRoot = (Join-Path $env:TEMP ("Railmark-Audit-" + [guid]::NewGuid().ToString('N').Substring(0, 8))),
  [string]$ReportPath = '',
  [switch]$CheckMissingWebView2,
  [switch]$KeepArtifacts
)
$ErrorActionPreference = 'Stop'

function Assert-StandardUser {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  return -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-WebView2Version {
  $key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  foreach ($root in @("HKLM:\SOFTWARE\WOW6432Node\$key", "HKLM:\SOFTWARE\$key", "HKCU:\Software\$key")) {
    $pv = (Get-ItemProperty -Path $root -Name pv -ErrorAction SilentlyContinue).pv
    if ($pv -and $pv -ne '0.0.0.0') { return $pv }
  }
  return ''
}

function Invoke-Step([string]$Name, [scriptblock]$Body) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $detail = & $Body
    $sw.Stop()
    return [ordered]@{ name = $Name; status = 'PASS'; ms = $sw.ElapsedMilliseconds; detail = $detail }
  } catch {
    $sw.Stop()
    return [ordered]@{ name = $Name; status = 'FAIL'; ms = $sw.ElapsedMilliseconds; error = $_.Exception.Message }
  }
}

$CandidateDir = (Resolve-Path $CandidateDir).Path
if (-not $ReportPath) { $ReportPath = Join-Path $AuditRoot 'device-audit-report.json' }
New-Item -ItemType Directory -Path $AuditRoot -Force | Out-Null

$os = Get-CimInstance Win32_OperatingSystem
$gitCmd = Get-Command git.exe -ErrorAction SilentlyContinue
$webview2 = Get-WebView2Version
$report = [ordered]@{
  generatedAt = (Get-Date).ToString('o')
  environment = [ordered]@{
    osCaption = $os.Caption
    osBuild = "$($os.Version) ($($os.BuildNumber))"
    arch = $env:PROCESSOR_ARCHITECTURE
    standardUser = (Assert-StandardUser)
    powershell = $PSVersionTable.PSVersion.ToString()
    webview2Version = $webview2
    gitPath = if ($gitCmd) { $gitCmd.Source } else { '' }
    gitVersion = if ($gitCmd) { (& $gitCmd.Source --version) } else { '' }
    gitConfig = if ($gitCmd) {
      [ordered]@{
        autocrlf = (& $gitCmd.Source config --get core.autocrlf 2>$null)
        ignorecase = (& $gitCmd.Source config --get core.ignorecase 2>$null)
        longpaths = (& $gitCmd.Source config --get core.longpaths 2>$null)
        sshCommand = (& $gitCmd.Source config --get core.sshCommand 2>$null)
      }
    } else { $null }
  }
  steps = @()
}

# 1. Candidate SHA-256 & Authenticode inspection
$report.steps += Invoke-Step 'candidate-integrity' {
  $sums = Join-Path $CandidateDir 'SHA256SUMS.txt'
  $meta = Get-Content (Join-Path $CandidateDir 'build.json') -Raw | ConvertFrom-Json
  foreach ($line in Get-Content $sums) {
    if (-not $line.Trim()) { continue }
    $expected, $name = $line -split '  ', 2
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $CandidateDir $name)).Hash.ToLowerInvariant()
    if ($actual -ne $expected.ToLowerInvariant()) { throw "Checksum mismatch for $name" }
  }
  $exePath = Join-Path $CandidateDir 'Railmark.exe'
  $sig = Get-AuthenticodeSignature -LiteralPath $exePath
  return [ordered]@{ version = $meta.version; commit = $meta.commit; channel = $meta.channel; signature = $sig.Status.ToString() }
}

# 2. Real Git for Windows NTFS matrix (Chinese + spaces, autocrlf, ignorecase, worktree, SSH path format)
$report.steps += Invoke-Step 'git-windows-ntfs-matrix' {
  if (-not $gitCmd) { throw 'git.exe not found in PATH' }
  $gitRoot = Join-Path $AuditRoot '测试 仓库'
  $bare = Join-Path $gitRoot 'remote.git'
  $cloneA = Join-Path $gitRoot '副本 甲'
  $cloneB = Join-Path $gitRoot '副本 乙'
  $wt = Join-Path $gitRoot '工作树 丙'
  New-Item -ItemType Directory -Path $gitRoot -Force | Out-Null
  & git init --bare $bare | Out-Null
  & git clone $bare $cloneA 2>&1 | Out-Null
  & git -C $cloneA config user.name 'Audit'
  & git -C $cloneA config user.email 'audit@local'
  & git -C $cloneA config core.autocrlf true
  & git -C $cloneA config core.ignorecase true
  Set-Content -Path (Join-Path $cloneA '说明 文档.txt') -Value "line1`r`nline2" -Encoding UTF8
  & git -C $cloneA add .
  & git -C $cloneA commit -m 'init' | Out-Null
  & git -C $cloneA push -u origin HEAD | Out-Null
  & git clone $bare $cloneB 2>&1 | Out-Null
  & git -C $cloneA worktree add -b 'feat/win-audit' $wt | Out-Null
  $status = (& git -C $cloneB status --porcelain)
  if ($status) { throw "Unexpected dirty CRLF status in fresh clone: $status" }
  # Verify SCP absolute vs relative remote strings survive git config verbatim
  & git -C $cloneB remote add abs 'git@example.com:/srv/git/team.git'
  & git -C $cloneB remote add rel 'git@example.com:team/repo.git'
  if ((& git -C $cloneB remote get-url abs) -ne 'git@example.com:/srv/git/team.git') { throw 'Absolute SCP slash lost' }
  if ((& git -C $cloneB remote get-url rel) -ne 'git@example.com:team/repo.git') { throw 'Relative SCP altered' }
  return [ordered]@{ clones = 2; worktrees = 1; chineseSpacePath = $true; crlfClean = $true }
}

# 3. Missing WebView2 runtime gate (only when -CheckMissingWebView2 is specified in a clean VM)
if ($CheckMissingWebView2) {
  $report.steps += Invoke-Step 'webview2-missing-gate' {
    if ($webview2) { throw "WebView2 ($webview2) is already installed; run this switch in a clean VM without WebView2." }
    $roaming = Join-Path $AuditRoot 'Roaming'
    $local = Join-Path $AuditRoot 'Local'
    New-Item -ItemType Directory -Path $roaming,$local -Force | Out-Null
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $CandidateDir 'Railmark.exe'
    $psi.UseShellExecute = $false
    $psi.Environment['APPDATA'] = $roaming
    $psi.Environment['LOCALAPPDATA'] = $local
    $p = [Diagnostics.Process]::Start($psi)
    if (-not $p.WaitForExit(15000)) { $p.Kill(); throw 'Process hung without WebView2' }
    $logFile = Join-Path $roaming 'Railmark\logs\last-startup-error.log'
    if (-not (Test-Path $logFile)) { throw 'Missing last-startup-error.log diagnostic' }
    return [ordered]@{ exitCode = $p.ExitCode; logBytes = (Get-Item $logFile).Length }
  }
}

# 4. Real install / real previous-package upgrade / downgrade rejection / single-instance LockFileEx / uninstall retention
if (-not $CheckMissingWebView2) {
  $report.steps += Invoke-Step 'install-upgrade-lock-uninstall' {
    $reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\app.railmark.desktop'
    if (Test-Path $reg) { throw 'Existing Railmark installation detected; run under a disposable test user.' }
    $meta = Get-Content (Join-Path $CandidateDir 'build.json') -Raw | ConvertFrom-Json
    $candSetup = Join-Path $CandidateDir "Railmark-$($meta.version)-windows-x64-setup.exe"
    $dest = Join-Path $AuditRoot '安装 目录'
    $local = Join-Path $AuditRoot 'Local'
    $roaming = Join-Path $AuditRoot 'Roaming'
    New-Item -ItemType Directory -Path $local,$roaming -Force | Out-Null

    $unblocked = [Collections.Generic.List[string]]::new()
    $invokeSetup = {
      param($file, $arg)
      if (Get-Item -LiteralPath $file -Stream Zone.Identifier -ErrorAction SilentlyContinue) {
        Unblock-File -LiteralPath $file
        $unblocked.Add((Split-Path $file -Leaf))
      }
      $proc = Start-Process -FilePath $file -ArgumentList $arg -PassThru
      if (-not $proc.WaitForExit(90000)) { throw "Installer timed out: $file" }
      return $proc.ExitCode
    }

    $upgradedFrom = 'fresh-install'
    if ($PreviousSetup) {
      $code = & $invokeSetup (Resolve-Path $PreviousSetup).Path "/S /D=$dest"
      if ($code -ne 0) { throw "Previous setup failed ($code)" }
      $upgradedFrom = (Get-ItemProperty $reg).DisplayVersion
    }

    $code = & $invokeSetup $candSetup "/S /D=$dest"
    if ($code -ne 0) { throw "Candidate setup failed ($code)" }
    Set-Content -Path (Join-Path $dest 'keep.txt') -Value 'user-file'

    # Downgrade rejection when PreviousSetup is provided
    $downgradeRejected = $null
    if ($PreviousSetup) {
      $dCode = & $invokeSetup (Resolve-Path $PreviousSetup).Path '/S'
      if ($dCode -eq 0) { throw 'Downgrade unexpectedly succeeded' }
      $downgradeRejected = $dCode
    }

    # Single-instance LockFileEx verification with isolated Data dir & broken TEMP
    $exe = Join-Path $dest 'Railmark.exe'
    $psi1 = New-Object Diagnostics.ProcessStartInfo($exe)
    $psi1.UseShellExecute = $false
    $psi1.Environment['LOCALAPPDATA'] = $local
    $psi1.Environment['APPDATA'] = $roaming
    $psi1.Environment['WEBVIEW2_USER_DATA_FOLDER'] = (Join-Path $local 'Railmark\WebView2')
    $p1 = [Diagnostics.Process]::Start($psi1)
    try {
      $dataDir = Join-Path $local 'Railmark\Data'
      $lockFile = Join-Path $dataDir 'desktop.lock'
      for ($i = 0; $i -lt 50 -and -not (Test-Path $lockFile); $i++) { Start-Sleep -Milliseconds 300 }
      if (-not (Test-Path $lockFile)) { throw 'desktop.lock not created by primary instance' }

      $psi2 = New-Object Diagnostics.ProcessStartInfo((Join-Path $CandidateDir 'Railmark.exe'))
      $psi2.UseShellExecute = $false
      $psi2.Environment['LOCALAPPDATA'] = $local
      $psi2.Environment['APPDATA'] = $roaming
      $psi2.Environment['TEMP'] = (Join-Path $AuditRoot '不存在\tmp')
      $psi2.Environment['TMP'] = (Join-Path $AuditRoot '不存在\tmp')
      $p2 = [Diagnostics.Process]::Start($psi2)
      if (-not $p2.WaitForExit(10000) -or $p2.ExitCode -ne 0) { throw "Second instance failed ($($p2.ExitCode))" }
      $lockOwner = (Get-Content $lockFile -Raw).Trim()
      if ($lockOwner -notmatch [regex]::Escape("$($p1.Id)")) { throw "Unexpected desktop.lock owner: $lockOwner (expected PID $($p1.Id))" }
    } finally {
      if (-not $p1.HasExited) { $p1.CloseMainWindow() | Out-Null; if (-not $p1.WaitForExit(10000)) { $p1.Kill() } }
    }

    # Uninstall must keep Data and unrelated keep.txt
    $uCode = & $invokeSetup (Join-Path $dest 'Uninstall.exe') '/S'
    if ($uCode -ne 0) { throw "Uninstall failed ($uCode)" }
    for ($i = 0; $i -lt 60 -and (Test-Path $reg); $i++) { Start-Sleep -Milliseconds 200 }
    if ((Test-Path $reg) -or (Test-Path $exe)) { throw 'Uninstall left app or registry behind' }
    if (-not (Test-Path (Join-Path $dest 'keep.txt'))) { throw 'Uninstall deleted unrelated file' }
    if (-not (Test-Path (Join-Path $local 'Railmark\Data'))) { throw 'Uninstall deleted user Data directory' }

    return [ordered]@{ upgradedFrom = $upgradedFrom; installedVersion = $meta.version; downgradeExitCode = $downgradeRejected; unblockedZoneIdentifier = @($unblocked); dataPreserved = $true }
  }
}

$failed = @($report.steps | Where-Object { $_.status -eq 'FAIL' })
$report.summary = [ordered]@{ total = $report.steps.Count; passed = $report.steps.Count - $failed.Count; failed = $failed.Count }
$report | ConvertTo-Json -Depth 6 | Set-Content -Path $ReportPath -Encoding UTF8
Write-Output "Report saved to: $ReportPath (passed=$($report.summary.passed)/$($report.summary.total))"
if (-not $KeepArtifacts -and $failed.Count -eq 0) {
  Get-ChildItem -Path $AuditRoot -Exclude (Split-Path $ReportPath -Leaf) | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}
if ($failed.Count -gt 0) { exit 1 }
