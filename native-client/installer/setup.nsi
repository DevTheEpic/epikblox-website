Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
Name "EpikBlox"
OutFile "../build/Epikblox-0.2.1-Setup.exe"
InstallDir "$LOCALAPPDATA\EpikBloxNative"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
BrandingText "EpikBlox • Native client"
!define MUI_ICON "../assets/icon.ico"
!define MUI_UNICON "../assets/icon.ico"
!define MUI_WELCOMEPAGE_TEXT "Install EpikBlox with its native game renderer and interface.$\r$\n$\r$\nWebsite Play links will open this client. Your account and saved games stay on the existing service."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\EpikbloxNative.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open EpikBlox Native"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section "Native client"
  SetOutPath "$INSTDIR"
  File "../build/EpikbloxNative.exe"
  File "../LICENSES.txt"
  FileOpen $0 "$INSTDIR\install.marker" w
  FileWrite $0 "EpikBlox native"
  FileClose $0
  SetOutPath "$INSTDIR\versions\0.2.1"
  File "../build/EpikbloxEngine.exe"
  File /oname=EpikbloxEngine.pck "../build/client.pck"
  WriteINIStr "$INSTDIR\current.ini" "client" "version" "0.2.1"
  CreateDirectory "$SMPROGRAMS\EpikBlox"
  CreateShortcut "$SMPROGRAMS\EpikBlox\EpikBlox.lnk" "$INSTDIR\EpikbloxNative.exe"
  CreateShortcut "$SMPROGRAMS\EpikBlox\Private gameplay test.lnk" "$INSTDIR\EpikbloxNative.exe" "--lab"
  CreateShortcut "$SMPROGRAMS\EpikBlox.lnk" "$INSTDIR\EpikbloxNative.exe"
  CreateShortcut "$DESKTOP\EpikBlox.lnk" "$INSTDIR\EpikbloxNative.exe"
  ; The stable protocol and shortcuts now launch the native renderer.
  WriteRegStr HKCU "Software\Classes\epikblox" "" "URL:EpikBlox Protocol"
  WriteRegStr HKCU "Software\Classes\epikblox" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\epikblox\DefaultIcon" "" '$\"$INSTDIR\EpikbloxNative.exe$\",0'
  WriteRegStr HKCU "Software\Classes\epikblox\shell\open\command" "" '$\"$INSTDIR\EpikbloxNative.exe$\" $\"%1$\"'
  Delete "$DESKTOP\EpikBlox Native.lnk"
  Delete "$SMPROGRAMS\EpikBlox Native\EpikBlox Native.lnk"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNative" "DisplayName" "EpikBlox"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNative" "DisplayVersion" "0.2.1"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNative" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNative" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNative" "NoRepair" 1
SectionEnd
Function .onInstSuccess
  ; electron-updater invokes NSIS with /S --updated --force-run.
  IfSilent 0 done
  Exec '$\"$INSTDIR\EpikbloxNative.exe$\"'
  done:
FunctionEnd
Section "Uninstall"
  ReadRegStr $0 HKCU "Software\Classes\epikblox\shell\open\command" ""
  ${If} $0 == '$\"$INSTDIR\EpikbloxNative.exe$\" $\"%1$\"'
    DeleteRegKey HKCU "Software\Classes\epikblox"
  ${EndIf}
  Delete "$SMPROGRAMS\EpikBlox.lnk"
  Delete "$DESKTOP\EpikBlox.lnk"
  Delete "$SMPROGRAMS\EpikBlox\EpikBlox.lnk"
  Delete "$SMPROGRAMS\EpikBlox\Private gameplay test.lnk"
  RMDir "$SMPROGRAMS\EpikBlox"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNative"
  RMDir /r "$INSTDIR\versions"
  RMDir /r "$INSTDIR\cache"
  Delete "$INSTDIR\EpikbloxNative.exe"
  Delete "$INSTDIR\LICENSES.txt"
  Delete "$INSTDIR\install.marker"
  Delete "$INSTDIR\current.ini"
  Delete "$INSTDIR\current.previous.ini"
  Delete "$INSTDIR\current.next.ini"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
