#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <wchar.h>
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE previous,PWSTR command,int show){
 (void)instance;(void)previous;(void)show;SetCurrentProcessExplicitAppUserModelID(L"EpikBlox.Client");WCHAR root[32768],path[32768],ini[32768],version[64];
 if(!GetModuleFileNameW(NULL,root,32768))return 1;WCHAR *slash=wcsrchr(root,L'\\');if(!slash)return 1;*slash=0;
 DWORD size=sizeof(path);LONG found=RegGetValueW(HKEY_CURRENT_USER,L"Software\\EpikBlox",L"ClientPath",RRF_RT_REG_SZ|RRF_SUBKEY_WOW6464KEY,NULL,path,&size);
 if(found!=ERROR_SUCCESS||GetFileAttributesW(path)==INVALID_FILE_ATTRIBUTES){
  swprintf(path,32768,L"%ls\\EpikBlox.exe",root);
  if(GetFileAttributesW(path)==INVALID_FILE_ATTRIBUTES){
   swprintf(ini,32768,L"%ls\\current.ini",root);GetPrivateProfileStringW(L"client",L"version",L"0.4.0",version,64,ini);for(WCHAR *p=version;*p;p++)if(!(*p>=L'0'&&*p<=L'9')&&*p!=L'.')return 1;
   swprintf(path,32768,L"%ls\\versions\\%ls\\EpikBlox.exe",root,version);
  }
 }
 SHELLEXECUTEINFOW run={sizeof(run)};run.fMask=SEE_MASK_NOCLOSEPROCESS;run.lpFile=path;run.lpParameters=command;run.lpDirectory=root;run.nShow=SW_SHOWNORMAL;
 if(!ShellExecuteExW(&run)){MessageBoxW(NULL,L"EpikBlox could not start. Extract the complete Epikblox ZIP and open EpikBlox.exe.",L"EpikBlox",MB_OK|MB_ICONERROR);return 1;}if(run.hProcess)CloseHandle(run.hProcess);return 0;
}
