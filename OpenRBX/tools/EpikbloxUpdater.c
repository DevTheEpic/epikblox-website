#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <wchar.h>
#include <wctype.h>
static HANDLE active;
static unsigned long long hashpath(const wchar_t* s){unsigned long long v=1469598103934665603ULL;for(;*s;++s){v^=(unsigned short)towlower(*s);v*=1099511628211ULL;}return v;}
__declspec(dllexport) void __cdecl EpikbloxCheckUpdates(const wchar_t* install){
    wchar_t disabled[4];if(active||GetEnvironmentVariableW(L"EPIKBLOX_DISABLE_UPDATES",disabled,4))return;
    wchar_t root[MAX_PATH],meta[MAX_PATH],dir[MAX_PATH],lease[MAX_PATH],helper[MAX_PATH],agent[MAX_PATH],cmd[4*MAX_PATH];
    if(!GetFullPathNameW(install,MAX_PATH,root,NULL)||wcslen(root)>MAX_PATH-40)return;
    swprintf_s(meta,MAX_PATH,L"%ls\\epikblox-release.json",root);if(GetFileAttributesW(meta)==INVALID_FILE_ATTRIBUTES)return;
    wchar_t local[MAX_PATH];if(FAILED(SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,local)))return;
    if(swprintf_s(dir,MAX_PATH,L"%ls\\Epikblox\\Updater\\%016llx",local,hashpath(root))<0)return;
    SHCreateDirectoryExW(NULL,dir,NULL);swprintf_s(lease,MAX_PATH,L"%ls\\active.lock",dir);
    for(int attempt=0;attempt<300;++attempt){
        active=CreateFileW(lease,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
        if(active!=INVALID_HANDLE_VALUE)break;active=NULL;if(GetLastError()!=ERROR_SHARING_VIOLATION)return;Sleep(100);
    }
    if(!active)return;
    swprintf_s(helper,MAX_PATH,L"%ls\\EpikbloxAvatar.exe",root);WIN32_FILE_ATTRIBUTE_DATA data;
    if(!GetFileAttributesExW(helper,GetFileExInfoStandard,&data))return;
    swprintf_s(agent,MAX_PATH,L"%ls\\agent-%08lx%08lx-%lu.exe",dir,data.ftLastWriteTime.dwHighDateTime,data.ftLastWriteTime.dwLowDateTime,data.nFileSizeLow);
    if(!CopyFileW(helper,agent,TRUE)&&GetLastError()!=ERROR_FILE_EXISTS)return;
    swprintf_s(cmd,4*MAX_PATH,L"\"%ls\" --update-agent \"%ls\" \"%ls\"",agent,root,lease);
    STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={};si.dwFlags=STARTF_USESHOWWINDOW;si.wShowWindow=SW_HIDE;
    if(CreateProcessW(agent,cmd,NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,dir,&si,&pi)){CloseHandle(pi.hThread);CloseHandle(pi.hProcess);}
}
BOOL WINAPI DllMain(HINSTANCE instance,DWORD why,LPVOID reserved){if(why==DLL_PROCESS_ATTACH)DisableThreadLibraryCalls(instance);if(why==DLL_PROCESS_DETACH && active){CloseHandle(active);active=NULL;}return TRUE;}
