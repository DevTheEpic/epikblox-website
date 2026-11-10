#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <wchar.h>
#include <wctype.h>

static HANDLE active;

static unsigned long long hashpath(const wchar_t *s) {
    unsigned long long value = 1469598103934665603ULL;
    for (; *s; ++s) {
        value ^= (unsigned short)towlower(*s);
        value *= 1099511628211ULL;
    }
    return value;
}

static BOOL updatePending(const wchar_t *dir) {
    wchar_t file[MAX_PATH];
    return swprintf_s(file,MAX_PATH,L"%ls\\pending",dir)>0 && GetFileAttributesW(file)!=INVALID_FILE_ATTRIBUTES;
}

__declspec(dllexport) void __cdecl EpikbloxCheckUpdates(const wchar_t *install) {
    wchar_t flag[4],root[MAX_PATH],meta[MAX_PATH],local[MAX_PATH],dir[MAX_PATH],lease[MAX_PATH];
    wchar_t helper[MAX_PATH],agent[MAX_PATH],exe[MAX_PATH],eventId[80],eventName[90];
    WIN32_FILE_ATTRIBUTE_DATA data;
    HANDLE events[3]={NULL,NULL,NULL};
    const wchar_t *suffixes[]={L".new",L".go",L".ok"};
    const wchar_t *app=NULL;
    BOOL first=FALSE, waitForCheck=FALSE;
    if (active || GetEnvironmentVariableW(L"EPIKBLOX_DISABLE_UPDATES",flag,4)) return;
    DWORD length=GetFullPathNameW(install,MAX_PATH,root,NULL);
    if (!length || length>=MAX_PATH-40) return;
    swprintf_s(meta,MAX_PATH,L"%ls\\epikblox-release.json",root);
    if (GetFileAttributesW(meta)==INVALID_FILE_ATTRIBUTES) return;
    if (FAILED(SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,local))) return;
    if (swprintf_s(dir,MAX_PATH,L"%ls\\Epikblox\\Updater\\%016llx",local,hashpath(root))<0) return;
    SHCreateDirectoryExW(NULL,dir,NULL);
    if (swprintf_s(lease,MAX_PATH,L"%ls\\active.lock",dir)<0) return;
    HANDLE probe=CreateFileW(lease,GENERIC_READ,0,NULL,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
    if (probe!=INVALID_HANDLE_VALUE) {first=TRUE;CloseHandle(probe);}
    for (int attempt=0; attempt<300; ++attempt) {
        active=CreateFileW(lease,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
        if (active!=INVALID_HANDLE_VALUE) break;
        active=NULL;
        if (GetLastError()!=ERROR_SHARING_VIOLATION) return;
        Sleep(100);
    }
    if (!active) return;
    if (GetEnvironmentVariableW(L"EPIKBLOX_SKIP_UPDATE_ONCE",flag,4)) {
        SetEnvironmentVariableW(L"EPIKBLOX_SKIP_UPDATE_ONCE",NULL);
        return;
    }
    swprintf_s(helper,MAX_PATH,L"%ls\\EpikbloxAvatar.exe",root);
    if (!GetFileAttributesExW(helper,GetFileExInfoStandard,&data)) return;
    if (swprintf_s(agent,MAX_PATH,L"%ls\\agent-%08lx%08lx-%lu.exe",dir,
        data.ftLastWriteTime.dwHighDateTime,data.ftLastWriteTime.dwLowDateTime,data.nFileSizeLow)<0) return;
    if (!CopyFileW(helper,agent,TRUE) && GetLastError()!=ERROR_FILE_EXISTS) return;
    if (first && GetModuleFileNameW(NULL,exe,MAX_PATH) && updatePending(dir)) {
        wchar_t *name=wcsrchr(exe,L'\\');
        if (name && (!_wcsicmp(name+1,L"EPIKBLOX Player.exe") || !_wcsicmp(name+1,L"EPIKBLOX Studio.exe"))) {
            app=name+1;
            swprintf_s(eventId,80,L"Local\\EpikbloxLaunch-%08lx-%08lx",GetCurrentProcessId(),GetTickCount());
            for (int i=0;i<3;++i) {
                swprintf_s(eventName,90,L"%ls%ls",eventId,suffixes[i]);
                events[i]=CreateEventW(NULL,TRUE,FALSE,eventName);
            }
            waitForCheck=events[0] && events[1] && events[2];
        }
    }
    size_t capacity=wcslen(GetCommandLineW())+4*MAX_PATH+160;
    wchar_t *command=(wchar_t*)HeapAlloc(GetProcessHeap(),0,capacity*sizeof(wchar_t));
    if (command) {
        if (waitForCheck)
            swprintf_s(command,capacity,L"\"%ls\" --update-launch \"%ls\" \"%ls\" \"%ls\" \"%ls\" %ls",
                       agent,root,lease,eventId,app,GetCommandLineW());
        else
            swprintf_s(command,capacity,L"\"%ls\" --update-agent \"%ls\" \"%ls\"",agent,root,lease);
        STARTUPINFOW si={sizeof(si)};
        PROCESS_INFORMATION pi={0};
        if (CreateProcessW(agent,command,NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,NULL,&si,&pi)) {
            if (waitForCheck) {
                HANDLE signals[]={events[0],events[1],pi.hProcess};
                if (WaitForMultipleObjects(3,signals,FALSE,4500)==WAIT_OBJECT_0) {
                    SetEvent(events[2]);
                    ExitProcess(0);
                }
            }
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
        }
        HeapFree(GetProcessHeap(),0,command);
    }
    for (int i=0;i<3;++i) if (events[i]) CloseHandle(events[i]);
}

BOOL WINAPI DllMain(HINSTANCE instance,DWORD why,LPVOID reserved) {
    if (why==DLL_PROCESS_ATTACH) DisableThreadLibraryCalls(instance);
    if (why==DLL_PROCESS_DETACH && active) {CloseHandle(active);active=NULL;}
    return TRUE;
}
