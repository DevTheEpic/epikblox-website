Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
Name "Updating EpikBlox"
OutFile "../build/EpikBloxMigration.exe"
RequestExecutionLevel user
SetCompressor lzma
; The embedded installer is already compressed. Avoid compressing it twice.
SetCompress off
AutoCloseWindow true
!define MUI_ICON "../assets/source/icon.ico"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
 IfFileExists "$LOCALAPPDATA\EpikBloxClient\EpikBloxClient.exe" launch 0
 InitPluginsDir
 SetOutPath "$PLUGINSDIR"
 File /oname=EpikBloxSetup.exe "../build/EpikBlox-0.3.6-Setup.exe"
 DetailPrint "Installing EpikBlox…"
 ExecWait '$\"$PLUGINSDIR\EpikBloxSetup.exe$\" /S /NOAUTORUN=1' $0
 ${If} $0 != 0
  MessageBox MB_ICONSTOP "EpikBlox could not install the update. Download the new client from the EpikBlox website. Your account and saved games are unchanged."
  SetErrorLevel 1
  Quit
 ${EndIf}
 launch:
 ${GetParameters} $0
 Exec '$\"$LOCALAPPDATA\EpikBloxClient\EpikBloxClient.exe$\" $0'
SectionEnd
