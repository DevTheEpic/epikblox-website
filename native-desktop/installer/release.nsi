Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
Name "EpikBlox"
OutFile "../build/EpikBlox-0.3.5-Setup.exe"
InstallDir "$LOCALAPPDATA\EpikBloxClient"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
BrandingText "EpikBlox"
!define MUI_ICON "../assets/source/icon.ico"
!define MUI_UNICON "../assets/source/icon.ico"
!define MUI_WELCOMEPAGE_TEXT "Install EpikBlox.$\r$\n$\r$\nBrowse and play games in the same app window. Your account and saved games remain on EpikBlox."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\EpikBloxClient.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open EpikBlox"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
 SetOutPath "$INSTDIR\versions\0.3.5"
 File /r /x ".*" "../build/preview/*"
 IfFileExists "$INSTDIR\versions\0.3.5\EpikBlox.exe" +3 0
  SetErrorLevel 1
  Abort "The app could not be installed. The previous app is unchanged."
 SetOutPath "$INSTDIR"
 File "../build/EpikBloxClient.exe"
 ClearErrors
 WriteINIStr "$INSTDIR\current.next.ini" "client" "version" "0.3.5"
 IfErrors activationFailed
 Delete "$INSTDIR\current.previous.ini"
 IfFileExists "$INSTDIR\current.ini" 0 activate
 ClearErrors
 Rename "$INSTDIR\current.ini" "$INSTDIR\current.previous.ini"
 IfErrors activationFailed
 activate:
 ClearErrors
 Rename "$INSTDIR\current.next.ini" "$INSTDIR\current.ini"
 IfErrors activationFailed
 WriteRegStr HKCU "Software\Classes\epikblox" "" "URL:EpikBlox Protocol"
 WriteRegStr HKCU "Software\Classes\epikblox" "URL Protocol" ""
 WriteRegStr HKCU "Software\Classes\epikblox\DefaultIcon" "" '$\"$INSTDIR\EpikBloxClient.exe$\",0'
 WriteRegStr HKCU "Software\Classes\epikblox\shell\open\command" "" '$\"$INSTDIR\EpikBloxClient.exe$\" $\"%1$\"'
 CreateDirectory "$SMPROGRAMS\EpikBlox"
 CreateShortcut "$SMPROGRAMS\EpikBlox\EpikBlox.lnk" "$INSTDIR\EpikBloxClient.exe"
 ; Keep one Start menu shortcut; the client repairs existing legacy shortcuts in place.
 CreateShortcut "$DESKTOP\EpikBlox.lnk" "$INSTDIR\EpikBloxClient.exe"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient" "DisplayName" "EpikBlox"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient" "DisplayVersion" "0.3.5"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient" "DisplayIcon" "$INSTDIR\EpikBloxClient.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
 WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient" "NoModify" 1
 WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient" "NoRepair" 1
 Goto done
 activationFailed:
 IfFileExists "$INSTDIR\current.ini" +2 0
  Rename "$INSTDIR\current.previous.ini" "$INSTDIR\current.ini"
 SetErrorLevel 1
 Abort "EpikBlox could not activate the update. Your previous installation is preserved."
 done:
SectionEnd
Function .onInstSuccess
 ${GetParameters} $0
 ${GetOptions} $0 "/NOAUTORUN=" $1
 ${If} $1 == "1"
  Return
 ${EndIf}
 IfSilent 0 done
 Exec '$\"$INSTDIR\EpikBloxClient.exe$\"'
 done:
FunctionEnd
Section "Uninstall"
 ReadRegStr $0 HKCU "Software\Classes\epikblox\shell\open\command" ""
 ${If} $0 == '$\"$INSTDIR\EpikBloxClient.exe$\" $\"%1$\"'
  DeleteRegKey HKCU "Software\Classes\epikblox"
  Delete "$DESKTOP\EpikBlox.lnk"
  Delete "$SMPROGRAMS\EpikBlox.lnk"
  Delete "$SMPROGRAMS\EpikBlox\EpikBlox.lnk"
  Delete "$SMPROGRAMS\EpikBlox\Private gameplay test.lnk"
  RMDir "$SMPROGRAMS\EpikBlox"
 ${EndIf}
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxClient"
 RMDir /r "$INSTDIR\versions"
 RMDir /r "$INSTDIR\Cache"
 Delete "$INSTDIR\EpikBloxClient.exe"
 Delete "$INSTDIR\current.ini"
 Delete "$INSTDIR\current.previous.ini"
 Delete "$INSTDIR\current.next.ini"
 Delete "$INSTDIR\Uninstall.exe"
 ; Preserve UserData and every retired installation/account/world.
 RMDir "$INSTDIR"
SectionEnd
