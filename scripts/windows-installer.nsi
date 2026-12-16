; Offline, per-user installer for a locally cross-compiled Tauri release.
; Pass the absolute paths of HEARTH_EXE and OUT_FILE and the VERSION to makensis.
Unicode True
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!define REG_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.hearthbudget.illinois"

Name "Hearth"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\Hearth"
BrandingText "Hearth  ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Hearth"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Hearth for Windows 11"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Hearth contributors"

!define MUI_ICON "../src-tauri/icons/icon.ico"
!define MUI_UNICON "../src-tauri/icons/icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Hearth"
!define MUI_WELCOMEPAGE_TEXT "Plan an Illinois home purchase and track your household budget.$\r$\n$\r$\nSetup adds Hearth to your Start menu. Your plans stay in a local SQLite database for your Windows account.$\r$\n$\r$\nThis offline build requires Windows 11 x64 with the Microsoft Edge WebView2 Runtime. Close Hearth before upgrading."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Hearth.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Remove Hearth from this account? Your local plans, recovery copies and exports will be preserved."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "This package requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

Section "Hearth"
  SetShellVarContext current
  SetRegView 64
  SetOutPath "$INSTDIR"
  File /oname=Hearth.exe "${HEARTH_EXE}"
  File "../LUCIDE-LICENSE.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Hearth.lnk" "$INSTDIR\Hearth.exe"
  WriteRegStr HKCU "${REG_KEY}" "DisplayName" "Hearth"
  WriteRegStr HKCU "${REG_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REG_KEY}" "DisplayIcon" "$INSTDIR\Hearth.exe"
  WriteRegStr HKCU "${REG_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REG_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REG_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REG_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${REG_KEY}" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  ClearErrors
  Delete "$INSTDIR\Hearth.exe"
  IfErrors 0 +3
    MessageBox MB_ICONEXCLAMATION "Close Hearth, then run the uninstaller again."
    Abort
  Delete "$SMPROGRAMS\Hearth.lnk"
  Delete "$INSTDIR\LUCIDE-LICENSE.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${REG_KEY}"
SectionEnd
