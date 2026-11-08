Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
Name "EpikBlox"
UninstallCaption "Uninstall EpikBlox"
OutFile "release\MakeUninstaller.exe"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma
!define MUI_ICON "..\native-desktop\assets\source\icon.ico"
!define MUI_UNICON "..\native-desktop\assets\source\icon.ico"
!ifdef EPIK_D3D12_TRIAL
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Remove this Direct3D 12 trial and its local profile from this folder?"
!else
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Remove EpikBlox, its saved sign-in, settings, caches and shortcuts from this computer? Your online account and saved games will remain."
!endif
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
 WriteUninstaller "$EXEDIR\bundle\Uninstall.exe"
SectionEnd
Function un.onInit
 ReadINIStr $0 "$INSTDIR\UserData\Runtime\EpikBlox.ini" "EpikBlox" "bundle"
 !ifdef EPIK_D3D12_TRIAL
 ReadINIStr $1 "$INSTDIR\UserData\Runtime\EpikBlox.ini" "EpikBlox" "rendererTrial"
 ${If} $0 != "0"
 ${OrIf} $1 != "Direct3D12"
 !else
 ${If} $0 != "1"
 !endif
  MessageBox MB_OK|MB_ICONSTOP "EpikBlox's bundle marker is missing. Extract Uninstall.exe beside the app before running it."
  SetErrorLevel 2
  Abort
 ${EndIf}
FunctionEnd
Section "Uninstall"
 SetRegView 64
 ; Verify the app is closed before deleting its runtime and encrypted profile.
 probe:
 !ifndef EPIK_D3D12_TRIAL
 FindWindow $0 "" "EpikBlox"
 StrCmp $0 0 +2
 Goto running
 !endif
 ClearErrors
 FileOpen $0 "$INSTDIR\EpikBlox.exe" a
 IfErrors running
 FileClose $0
 ClearErrors
 FileOpen $0 "$INSTDIR\UserData\Runtime\EpikBlox.exe" a
 IfErrors running
 FileClose $0
 Goto cleanup
 running:
 IfSilent failed
 MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Close EpikBlox before uninstalling it." IDRETRY probe
 failed:
 SetErrorLevel 3
 Abort
 cleanup:
 RMDir /r "$INSTDIR\UserData\Profile"
 !include "release\uninstall-files.nsh"
 ; Only the product-owned data location is recursive. Bundle files above are
 ; individually removed, preserving anything else in the extraction folder.
 !ifndef EPIK_D3D12_TRIAL
 RMDir /r "$LOCALAPPDATA\EpikBloxClient\UserData"
 RMDir /r "$LOCALAPPDATA\EpikBloxClient\Cache"
 RMDir /r "$LOCALAPPDATA\EpikBloxClient\versions"
 Delete "$LOCALAPPDATA\EpikBloxClient\EpikBloxClient.exe"
 Delete "$LOCALAPPDATA\EpikBloxClient\Uninstall.exe"
 Delete "$LOCALAPPDATA\EpikBloxClient\current.ini"
 Delete "$LOCALAPPDATA\EpikBloxClient\current.previous.ini"
 Delete "$LOCALAPPDATA\EpikBloxClient\current.next.ini"
 RMDir "$LOCALAPPDATA\EpikBloxClient"
 DeleteRegKey HKCU "Software\Classes\epikblox"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient"
 DeleteRegKey HKCU "Software\EpikBlox"
 SetRegView 32
 DeleteRegKey HKCU "Software\Classes\epikblox"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient"
 DeleteRegKey HKCU "Software\EpikBlox"
 SetRegView 64
 Delete "$DESKTOP\EpikBlox.lnk"
 Delete "$SMPROGRAMS\EpikBlox.lnk"
 Delete "$SMPROGRAMS\EpikBlox Studio.lnk"
 Delete "$SMPROGRAMS\EpikBlox\EpikBlox.lnk"
 Delete "$SMPROGRAMS\EpikBlox\Private gameplay test.lnk"
 RMDir "$SMPROGRAMS\EpikBlox"
 FindFirst $0 $1 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\EpikBlox*.lnk"
 pins:
 StrCmp $1 "" pinsDone
 Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\$1"
 FindNext $0 $1
 Goto pins
 pinsDone:
 FindClose $0
 !endif
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
 System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
