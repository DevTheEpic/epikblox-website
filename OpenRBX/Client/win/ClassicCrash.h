#pragma once
#include <windows.h>
#include <shlobj.h>
#include <strsafe.h>

namespace ClassicCrash {
struct Details {
    wchar_t log[MAX_PATH],exe[MAX_PATH],arguments[2*MAX_PATH+64];
    volatile LONG entered;
    Details():entered(0){log[0]=exe[0]=arguments[0]=0;}
};
inline Details& details(){static Details value;return value;}
inline void prepare(){
    Details& d=details();wchar_t base[MAX_PATH],dir[MAX_PATH];
    if(FAILED(SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,base)) ||
       FAILED(StringCchPrintfW(dir,MAX_PATH,L"%s\\Epikblox\\CrashReports",base)))return;
    int result=SHCreateDirectoryExW(NULL,dir,NULL);
    if(result!=ERROR_SUCCESS && result!=ERROR_FILE_EXISTS && result!=ERROR_ALREADY_EXISTS)return;
    SYSTEMTIME t;GetSystemTime(&t);
    StringCchPrintfW(d.log,MAX_PATH,L"%s\\%04u%02u%02u-%02u%02u%02u-%lu.txt",dir,t.wYear,t.wMonth,t.wDay,t.wHour,t.wMinute,t.wSecond,GetCurrentProcessId());
    if(GetModuleFileNameW(NULL,d.exe,MAX_PATH))
        StringCchPrintfW(d.arguments,2*MAX_PATH+64,L"\"%s\" --crash-notice",d.exe);
}
inline LONG record(EXCEPTION_POINTERS* e){
    Details& d=details();if(InterlockedExchange(&d.entered,1))return EXCEPTION_EXECUTE_HANDLER;
    HANDLE out=CreateFileW(d.log,GENERIC_WRITE,FILE_SHARE_READ,NULL,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,NULL);
    if(out!=INVALID_HANDLE_VALUE){
        char text[256];SYSTEMTIME t;GetSystemTime(&t);DWORD code=e && e->ExceptionRecord?e->ExceptionRecord->ExceptionCode:0;
        StringCchPrintfA(text,256,"EPIKBLOX stopped at %04u-%02u-%02u %02u:%02u:%02u UTC\r\nException 0x%08lX\r\nProcess %lu, thread %lu\r\n",
            t.wYear,t.wMonth,t.wDay,t.wHour,t.wMinute,t.wSecond,code,GetCurrentProcessId(),GetCurrentThreadId());
        DWORD n;WriteFile(out,text,lstrlenA(text),&n,NULL);FlushFileBuffers(out);CloseHandle(out);
    }
    STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={0};
    if(d.arguments[0] && CreateProcessW(d.exe,d.arguments,NULL,NULL,FALSE,0,NULL,NULL,&si,&pi)){CloseHandle(pi.hThread);CloseHandle(pi.hProcess);}
    return EXCEPTION_EXECUTE_HANDLER;
}
inline void notice(){MessageBoxW(NULL,L"EPIKBLOX closed unexpectedly. You can reopen the app. Crash reports are stored in %LOCALAPPDATA%\\Epikblox\\CrashReports.",L"EPIKBLOX recovery",MB_OK|MB_ICONERROR);}
}
