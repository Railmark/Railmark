Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "WordFunc.nsh"
!include "Win\COM.nsh"

!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\app.railmark.desktop"
Name "Railmark"
OutFile "Railmark-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Railmark"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
VIProductVersion "${NUMERIC_VERSION}.0"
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
  IfFileExists "$DESKTOP\Railmark.lnk" done
  ClearErrors
  CreateShortcut "$DESKTOP\Railmark.lnk" "$INSTDIR\Railmark.exe"
  IfErrors failed
  WriteRegDWORD HKCU "${KEY}" "DesktopShortcut" 1
  IfErrors failed done
  failed:
  MessageBox MB_ICONEXCLAMATION|MB_OK "$(CloseFirst)" /SD IDOK
  done:
FunctionEnd

!macro RemoveOurShortcut LINK FLAG
  ReadRegDWORD $4 HKCU "${KEY}" "${FLAG}"
  ${If} $4 == 1
  ${AndIf} ${FileExists} "${LINK}"
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r5 ""
    ${If} $5 P<> 0
      StrCpy $6 0
      ${IUnknown::QueryInterface} $5 '("${IID_IPersistFile}",.r6)'
      ${If} $6 P<> 0
        ${IPersistFile::Load} $6 '("${LINK}",0).r7'
        ${If} $7 = 0
          ${IShellLink::GetPath} $5 '(.r8,${NSIS_MAX_STRLEN},0,4).r7'
          ${If} $7 = 0
          ${AndIf} $8 == "$INSTDIR\Railmark.exe"
            Delete "${LINK}"
          ${EndIf}
        ${EndIf}
        ${IUnknown::Release} $6 ""
      ${EndIf}
      ${IUnknown::Release} $5 ""
    ${EndIf}
  ${EndIf}
!macroend

Section
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCmp $0 "$INSTDIR" 0 conflict
    ReadRegStr $1 HKCU "${KEY}" "DisplayVersion"
    ; Previous releases stored only a three-part stable DisplayVersion.
    ${WordReplace} "$1" "-beta." "." "+*" $3
    ${If} $3 == $1
      StrCpy $3 "$1.65535"
    ${EndIf}
    ${VersionCompare} "$3" "${UPGRADE_VERSION}" $2
    StrCmp $2 1 conflict
  ${Else}
    IfFileExists "$INSTDIR\Railmark.exe" conflict
    IfFileExists "$INSTDIR\Uninstall.exe" conflict
  ${EndIf}
  IfFileExists "$INSTDIR\Railmark.new" conflict
  IfFileExists "$INSTDIR\Railmark.previous" conflict
  IfFileExists "$INSTDIR\Uninstall.previous" conflict
  StrCpy $9 0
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
  IfFileExists "$INSTDIR\Uninstall.exe" 0 write
  Rename "$INSTDIR\Uninstall.exe" "$INSTDIR\Uninstall.previous"
  IfErrors rollbackNew
  write:
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors rollbackUninstaller
  IfFileExists "$SMPROGRAMS\Railmark.lnk" register
  CreateShortCut "$SMPROGRAMS\Railmark.lnk" "$INSTDIR\Railmark.exe"
  IfErrors rollbackUninstaller
  StrCpy $9 1
  WriteRegDWORD HKCU "${KEY}" "MenuShortcut" 1
  register:
  WriteRegStr HKCU "${KEY}" "DisplayName" "Railmark"
  WriteRegStr HKCU "${KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Railmark.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  IfErrors rollbackUninstaller
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  IfErrors rollbackUninstaller
  Delete "$INSTDIR\Uninstall.previous"
  Delete "$INSTDIR\Railmark.previous"
  Goto done
  rollbackUninstaller:
  ${If} $9 == 1
    Delete "$SMPROGRAMS\Railmark.lnk"
    DeleteRegValue HKCU "${KEY}" "MenuShortcut"
  ${EndIf}
  ${If} $0 == ""
    DeleteRegKey HKCU "${KEY}"
  ${EndIf}
  Delete "$INSTDIR\Uninstall.exe"
  Rename "$INSTDIR\Uninstall.previous" "$INSTDIR\Uninstall.exe"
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
  !insertmacro RemoveOurShortcut "$SMPROGRAMS\Railmark.lnk" "MenuShortcut"
  !insertmacro RemoveOurShortcut "$DESKTOP\Railmark.lnk" "DesktopShortcut"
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
