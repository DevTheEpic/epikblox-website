#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <wchar.h>
#include <stdlib.h>
#include "discord_presence.c"

static void migrate_session(const WCHAR *profile){
 WCHAR marker[32768],old[32768],saved[32768];
 swprintf(marker,32768,L"%ls\\legacy-session-imported",profile);
 if(GetFileAttributesW(marker)!=INVALID_FILE_ATTRIBUTES)return;
 swprintf(saved,32768,L"%ls\\native-session.bin",profile);
 DWORD n=GetEnvironmentVariableW(L"LOCALAPPDATA",old,32768);
 if(n&&n<32000&&GetFileAttributesW(saved)==INVALID_FILE_ATTRIBUTES){
  wcscat_s(old,32768,L"\\EpikBloxClient\\UserData\\native-session.bin");
  if(GetFileAttributesW(old)!=INVALID_FILE_ATTRIBUTES&&!CopyFileW(old,saved,TRUE))return;
 }
 HANDLE file=CreateFileW(marker,GENERIC_WRITE,FILE_SHARE_READ,NULL,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,NULL);
 if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);
}

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE previous,PWSTR command,int show){
 (void)instance;(void)previous;(void)show;
#ifdef EPIK_STUDIO
 const WCHAR *mode=L"--studio";
 SetCurrentProcessExplicitAppUserModelID(L"EpikBlox.Studio");
#else
 const WCHAR *mode=L"";
 SetCurrentProcessExplicitAppUserModelID(L"EpikBlox.Client");
#endif
#ifdef EPIK_D3D12
 // Mesa reads this when the child creates its first graphics context.
 if (!SetEnvironmentVariableW(L"GALLIUM_DRIVER", L"d3d12")) {
  MessageBoxW(NULL,L"Could not select the Direct3D 12 renderer.",L"EpikBlox",MB_OK|MB_ICONERROR);
  return 1;
 }
#endif
 WCHAR root[32768],runtime[32768],exe[32768],profile[32768];
 if(!GetModuleFileNameW(NULL,root,32768))return 1;
 WCHAR *slash=wcsrchr(root,L'\\');if(!slash)return 1;*slash=0;
#ifdef EPIK_STUDIO
 // The Studio entry is distributed immediately inside the bundle's UserData.
 slash=wcsrchr(root,L'\\');
 if(!slash || _wcsicmp(slash+1,L"UserData")!=0){
  MessageBoxW(NULL,L"Open EpikBloxStudio.exe from the extracted UserData folder.",L"EpikBlox Studio",MB_OK|MB_ICONERROR);
  return 1;
 }
 *slash=0;
#endif
 if(wcslen(root)>30000)return 1;
 swprintf(runtime,32768,L"%ls\\UserData\\Runtime",root);
 swprintf(exe,32768,L"%ls\\EpikBlox.exe",runtime);
 swprintf(profile,32768,L"%ls\\UserData",root);CreateDirectoryW(profile,NULL);
 swprintf(profile,32768,L"%ls\\UserData\\Profile",root);CreateDirectoryW(profile,NULL);
 migrate_session(profile);
 size_t length=wcslen(exe)+wcslen(command)+wcslen(profile)+wcslen(mode)+40;
 if(length>=32767)return 1;
 WCHAR *parameters=(WCHAR*)calloc(length,sizeof(WCHAR));if(!parameters)return 1;
 swprintf(parameters,length,L"\"%ls\" %ls %ls --data-dir=\"%ls\"",exe,mode,command,profile);
 STARTUPINFOW startup={sizeof(startup)};PROCESS_INFORMATION process={0};
 SetEnvironmentVariableW(L"EPIKBLOX_BUNDLE_PRESENCE",L"1");
 BOOL started=CreateProcessW(exe,parameters,NULL,NULL,FALSE,0,NULL,runtime,&startup,&process);
 free(parameters);
 if(!started){MessageBoxW(NULL,L"EpikBlox could not start. The UserData folder must stay beside the app.",L"EpikBlox",MB_OK|MB_ICONERROR);return 1;}
 CloseHandle(process.hThread);
#ifdef EPIK_STUDIO
 ep_discord_start_for_role(process.dwProcessId,TRUE);
#else
 ep_discord_start_for(process.dwProcessId);
#endif
 WaitForSingleObject(process.hProcess,INFINITE);
 ep_discord_stop();
 DWORD code=1;GetExitCodeProcess(process.hProcess,&code);CloseHandle(process.hProcess);
 return (int)code;
}
