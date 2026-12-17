Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "WordFunc.nsh"

!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\app.railmark.desktop"
Name "Railmark"
OutFile "Railmark-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Railmark"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Railmark"
VIAddVersionKey "FileDescription" "Railmark Setup"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${PUBLISHER}"
!define MUI_ICON "Railmark.ico"
!define MUI_UNICON "Railmark.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Railmark.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(DesktopShortcut)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
LangString DesktopShortcut ${LANG_ENGLISH} "Create a desktop shortcut"
LangString DesktopShortcut ${LANG_SIMPCHINESE} "创建桌面快捷方式"
LangString CloseFirst ${LANG_ENGLISH} "Close Railmark and check folder permissions before trying again."
LangString CloseFirst ${LANG_SIMPCHINESE} "请退出 Railmark 并检查目录权限，然后重试。"
LangString Conflict ${LANG_ENGLISH} "Check the installation folder and version. Use the installed folder and the same or a newer version."
LangString Conflict ${LANG_SIMPCHINESE} "请检查安装目录与版本。升级时请选择原目录，并使用相同或更高的版本。"

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP|MB_OK "Railmark requires 64-bit Windows 10 or later." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
FunctionEnd

Function DesktopShortcut
  CreateShortcut "$DESKTOP\Railmark.lnk" "$INSTDIR\Railmark.exe"
FunctionEnd

Section
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCmp $0 "$INSTDIR" 0 conflict
    ReadRegStr $1 HKCU "${KEY}" "DisplayVersion"
    ${VersionCompare} "$1" "${VERSION}" $2
    StrCmp $2 1 conflict
  ${Else}
    IfFileExists "$INSTDIR\Railmark.exe" conflict
    IfFileExists "$INSTDIR\Uninstall.exe" conflict
  ${EndIf}
  IfFileExists "$INSTDIR\Railmark.new" conflict
  IfFileExists "$INSTDIR\Railmark.previous" conflict
  ClearErrors
  SetOutPath "$INSTDIR"
  IfErrors busy
  File /oname=Railmark.new "Railmark.exe"
  IfErrors busy
  IfFileExists "$INSTDIR\Railmark.exe" 0 replace
  ; Deny replacement of a running executable. Never terminate the user's process.
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\Railmark.exe",i 0x40000000,i 0,p 0,i 3,i 0,p 0)p.r3'
  StrCmp $3 -1 busy
  System::Call 'kernel32::CloseHandle(p r3)'
  Rename "$INSTDIR\Railmark.exe" "$INSTDIR\Railmark.previous"
  IfErrors busy
  replace:
  Rename "$INSTDIR\Railmark.new" "$INSTDIR\Railmark.exe"
  IfErrors rollback
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors rollbackNew
  CreateShortCut "$SMPROGRAMS\Railmark.lnk" "$INSTDIR\Railmark.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Railmark"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Railmark.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  IfErrors rollbackNew
  Delete "$INSTDIR\Railmark.previous"
  Goto done
  rollbackNew:
  Delete "$INSTDIR\Railmark.exe"
  rollback:
  Rename "$INSTDIR\Railmark.previous" "$INSTDIR\Railmark.exe"
  busy:
  Delete "$INSTDIR\Railmark.new"
  MessageBox MB_ICONSTOP|MB_OK "$(CloseFirst)" /SD IDOK
  SetErrorLevel 2
  Abort
  conflict:
  MessageBox MB_ICONSTOP|MB_OK "$(Conflict)" /SD IDOK
  SetErrorLevel 3
  Abort
  done:
SectionEnd

Section "Uninstall"
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" 0 busy
  ClearErrors
  Delete "$INSTDIR\Railmark.exe"
  IfErrors busy
  Delete "$SMPROGRAMS\Railmark.lnk"
  Delete "$DESKTOP\Railmark.lnk"
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Goto done
  busy:
  MessageBox MB_ICONSTOP|MB_OK "$(CloseFirst)" /SD IDOK
  SetErrorLevel 2
  Abort
  done:
SectionEnd
