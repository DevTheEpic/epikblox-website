Unicode True
Name "EpikBlox Native"
OutFile "../build/EpikbloxNative.exe"
RequestExecutionLevel user
SilentInstall silent
Icon "../assets/icon.ico"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
Section
  ReadINIStr $0 "$EXEDIR\current.ini" "client" "version"
  ${If} $0 == ""
    ReadINIStr $0 "$EXEDIR\current.previous.ini" "client" "version"
  ${EndIf}
  StrLen $1 $0
  ${If} $1 < 5
  ${OrIf} $1 > 32
    MessageBox MB_ICONSTOP "The native client installation is incomplete. Run the installer again."
    Quit
  ${EndIf}
  StrCpy $2 0
  validate:
    StrCpy $3 $0 1 $2
    ${If} $3 == ""
      Goto valid
    ${EndIf}
    ${If} $3 != "."
    ${AndIf} $3 != "0"
    ${AndIf} $3 != "1"
    ${AndIf} $3 != "2"
    ${AndIf} $3 != "3"
    ${AndIf} $3 != "4"
    ${AndIf} $3 != "5"
    ${AndIf} $3 != "6"
    ${AndIf} $3 != "7"
    ${AndIf} $3 != "8"
    ${AndIf} $3 != "9"
      MessageBox MB_ICONSTOP "The native client version setting is invalid. Run the installer again."
      Quit
    ${EndIf}
    IntOp $2 $2 + 1
    Goto validate
  valid:
  IfFileExists "$EXEDIR\versions\$0\EpikbloxEngine.exe" 0 missing
  IfFileExists "$EXEDIR\versions\$0\EpikbloxEngine.pck" 0 missing
  ${GetParameters} $4
  SetOutPath "$EXEDIR\versions\$0"
  Exec '"$EXEDIR\versions\$0\EpikbloxEngine.exe" -- $4'
  Quit
  missing:
    MessageBox MB_ICONSTOP "Native client files are missing. Run the installer again to repair this installation."
SectionEnd
