Unicode true
!include "MUI2.nsh"
Name "EpikBlox Native Gameplay Development"
OutFile "../build/EpikBlox-Native-Gameplay-Dev-Setup.exe"
InstallDir "$LOCALAPPDATA\EpikBloxNativePreview"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "../assets/source/icon.ico"
!define MUI_UNICON "../assets/source/icon.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
 SetOutPath "$INSTDIR\App"
 File /r "../build/preview/*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateDirectory "$SMPROGRAMS\EpikBlox Native Preview"
 CreateShortcut "$SMPROGRAMS\EpikBlox Native Preview\Private gameplay lab.lnk" "$INSTDIR\App\EpikRenderer.exe" "--local"
 CreateShortcut "$SMPROGRAMS\EpikBlox Native Preview\Native renderer comparison.lnk" "$INSTDIR\App\EpikRenderer.exe"
 CreateShortcut "$SMPROGRAMS\EpikBlox Native Preview\EpikBlox development client.lnk" "$INSTDIR\App\EpikBlox.exe"
 CreateShortcut "$SMPROGRAMS\EpikBlox Native Preview\Uninstall preview.lnk" "$INSTDIR\Uninstall.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNativePreview" "DisplayName" "EpikBlox Native Gameplay Development"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNativePreview" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNativePreview" "DisplayIcon" "$INSTDIR\App\EpikBlox.exe"
SectionEnd
Section "Uninstall"
 RMDir /r "$INSTDIR\App"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir /r "$SMPROGRAMS\EpikBlox Native Preview"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EpikBloxNativePreview"
 ; UserData is intentionally preserved. Production app and protocol handler are untouched.
 RMDir "$INSTDIR"
SectionEnd
