# Only on disposable hosted runners. Never change an existing installation.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RAILMARK_RUNNER -ne 'github-hosted') {
  throw 'Requires a disposable GitHub-hosted runner'
}
$registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\app.railmark.desktop'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Railmark.lnk'
if ((Test-Path $registry) -or (Test-Path $shortcut)) { throw 'Existing Railmark installation' }
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Railmark.lnk'
if (Test-Path $desktop) { throw 'Existing desktop shortcut' }
Set-Content $desktop 'pre-existing shortcut fixture'
$desktopHash = (Get-FileHash $desktop).Hash
$root = Join-Path $env:RUNNER_TEMP ("Railmark 测试 " + [guid]::NewGuid())
$dest = Join-Path $root '应用 程序'
$env:RAILMARK_LOCAL = Join-Path $root 'Local'
$env:RAILMARK_ROAMING = Join-Path $root 'Roaming'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $root 'Local\Railmark\WebView2'
New-Item -ItemType Directory -Path $env:RAILMARK_ROAMING,$env:RAILMARK_LOCAL | Out-Null
$meta = Get-Content dist/windows/x64/build.json -Raw | ConvertFrom-Json
$setup = (Get-Item "dist/windows/x64/Railmark-$($meta.version)-windows-x64-setup.exe").FullName
$exe = Join-Path $dest 'Railmark.exe'
function Invoke-Installer([string]$File, [string]$Arguments) {
  $process = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru
  if (!$process.WaitForExit(90000) -or $process.ExitCode -ne 0) { throw "Installer failed ($($process.ExitCode))" }
}
function Confirm-Install {
  $entry = Get-ItemProperty $registry
  if ($entry.DisplayVersion -ne $meta.version -or $entry.Publisher -ne $meta.publisher -or
      $entry.InstallLocation -ne $dest -or !(Test-Path $shortcut) -or
      (Get-FileHash $exe).Hash -ne (Get-FileHash dist/windows/x64/Railmark.exe).Hash) { throw 'Incorrect installation' }
}
# /D is last and unquoted even when the NSIS target contains spaces.
Invoke-Installer $setup "/S /D=$dest"
Confirm-Install
Set-Content (Join-Path $dest 'keep.txt') 'unrelated file'
node scripts/windows/webview-smoke.mjs $exe
if ($LASTEXITCODE) { throw 'WebView2 smoke failed' }
$data = Join-Path $env:RAILMARK_LOCAL 'Railmark\Data'
$catalog = Join-Path $data 'railmark-catalog.sqlite3'
if (!(Test-Path $catalog)) { throw 'Desktop catalog missing' }
$files = @(Get-ChildItem $data -Filter '????????-????-????-????-????????????.sqlite3')
if ($files.Count -ne 1) { throw 'Expected one registered workspace' }
$db = $files[0].FullName
$hash = (Get-FileHash $db).Hash
$lock = [IO.File]::OpenRead((Join-Path $dest 'Uninstall.exe'))
try {
  $attempt = Start-Process $setup -ArgumentList '/S' -PassThru
  if (!$attempt.WaitForExit(90000) -or $attempt.ExitCode -ne 2) { throw 'Expected rollback on locked uninstaller' }
} finally { $lock.Dispose() }
Confirm-Install
Invoke-Installer $setup '/S'
Confirm-Install
# A beta cannot replace a stable installation of the same base version.
if ($meta.version -match '^(.+)-beta\.\d+$') {
  Set-ItemProperty $registry -Name DisplayVersion -Value $Matches[1]
  $attempt = Start-Process $setup -ArgumentList '/S' -PassThru
  if (!$attempt.WaitForExit(90000) -or $attempt.ExitCode -ne 3) { throw 'Expected beta downgrade rejection' }
}
# Exercise the upgrade branch with an older registration, not a legacy binary.
Set-ItemProperty $registry -Name DisplayVersion -Value '0.0.0'
Invoke-Installer $setup '/S'
Confirm-Install
if ((Get-FileHash $db).Hash -ne $hash) { throw 'Installer modified the database' }
node scripts/windows/webview-smoke.mjs $exe --reopen
if ($LASTEXITCODE) { throw 'Workspace not restored' }
$hash = (Get-FileHash $db).Hash
Invoke-Installer (Join-Path $dest 'Uninstall.exe') '/S'
for ($i=0; $i -lt 100 -and (Test-Path $registry); $i++) { Start-Sleep -Milliseconds 200 }
if ((Test-Path $registry) -or (Test-Path $shortcut) -or (Test-Path $exe) -or
    !(Test-Path (Join-Path $dest 'keep.txt')) -or (Get-FileHash $db).Hash -ne $hash) { throw 'Unsafe uninstall' }
if (!(Test-Path $catalog)) { throw 'Uninstaller removed profile registry' }
if ((Get-FileHash $desktop).Hash -ne $desktopHash) { throw 'Pre-existing desktop shortcut changed' }
Remove-Item -LiteralPath $desktop
Write-Output 'Install, repeat install, upgrade registration, reopen and uninstall passed'
