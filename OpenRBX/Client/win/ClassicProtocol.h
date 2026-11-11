#ifndef EPIKBLOX_CLASSIC_PROTOCOL_H
#define EPIKBLOX_CLASSIC_PROTOCOL_H
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <string>
#include <cwctype>

namespace ClassicProtocol {
const ULONG_PTR message=0x45504b4c;
inline bool valid(const std::wstring& value){
    return value.size()<=1800 && value.find_first_of(L"\r\n\t \\\"#")==std::wstring::npos &&
        (value.find(L"epikblox://play?game=")==0 || value==L"epikblox://build" || value.find(L"epikblox://build?game=")==0);
}
inline std::wstring argument(){
    int count=0;LPWSTR* argv=CommandLineToArgvW(GetCommandLineW(),&count);std::wstring url;
    if(argv){for(int i=1;i<count;++i)if(valid(argv[i])){url=argv[i];break;}LocalFree(argv);}return url;
}
inline HANDLE profile(){
    wchar_t path[MAX_PATH],local[MAX_PATH];GetModuleFileNameW(NULL,path,MAX_PATH);
    DWORD n=GetEnvironmentVariableW(L"LOCALAPPDATA",local,MAX_PATH);if(!n||n>=MAX_PATH)local[0]=0;
    DWORD hash=2166136261UL;std::wstring key=std::wstring(path)+L":"+local;
    for(size_t i=0;i<key.size();++i){hash^=(unsigned short)towlower(key[i]);hash*=16777619UL;}
    return (HANDLE)(UINT_PTR)(hash|1);
}
struct Target{HANDLE profile;HWND window;};
inline BOOL CALLBACK find(HWND window,LPARAM data){
    Target* t=(Target*)data;if(GetPropW(window,L"Epikblox.Player.Profile")!=t->profile)return TRUE;t->window=window;return FALSE;
}
inline bool forward(const std::wstring& url){
    if(!valid(url))return false;Target t={profile(),NULL};EnumWindows(find,(LPARAM)&t);if(!t.window)return false;
    COPYDATASTRUCT cd={message,(DWORD)((url.size()+1)*sizeof(wchar_t)),(void*)url.c_str()};DWORD_PTR result=0;
    if(!SendMessageTimeoutW(t.window,WM_COPYDATA,0,(LPARAM)&cd,SMTO_ABORTIFHUNG,700,&result)||!result)return false;
    if(IsIconic(t.window))ShowWindow(t.window,SW_RESTORE);SetForegroundWindow(t.window);return true;
}
inline void setKey(const std::wstring& key,const wchar_t* field,const std::wstring& data){
    HKEY h=NULL;if(RegCreateKeyExW(HKEY_CURRENT_USER,key.c_str(),0,NULL,REG_OPTION_NON_VOLATILE,KEY_SET_VALUE,NULL,&h,NULL)==ERROR_SUCCESS){
        RegSetValueExW(h,field,0,REG_SZ,(const BYTE*)data.c_str(),(DWORD)((data.size()+1)*sizeof(wchar_t)));RegCloseKey(h);}
}
inline void registerPlayer(){
    if(GetEnvironmentVariableW(L"EPIKBLOX_DISABLE_REGISTRATION",NULL,0))return;
    wchar_t path[MAX_PATH];DWORD size=GetModuleFileNameW(NULL,path,MAX_PATH);if(!size||size>=MAX_PATH)return;
    std::wstring root(path);size_t slash=root.rfind(L'\\');if(slash==std::wstring::npos)return;root.resize(slash);
    std::wstring exe=root+L"\\EPIKBLOX Player.exe";
    if(GetFileAttributesW((root+L"\\epikblox-release.json").c_str())==INVALID_FILE_ATTRIBUTES || GetFileAttributesW(exe.c_str())==INVALID_FILE_ATTRIBUTES)return;
    const std::wstring key=L"Software\\Classes\\epikblox";
    const std::wstring command=L"\""+exe+L"\" \"%1\"";HKEY h=NULL;
    if(RegOpenKeyExW(HKEY_CURRENT_USER,(key+L"\\shell\\open\\command").c_str(),0,KEY_QUERY_VALUE,&h)==ERROR_SUCCESS){
        wchar_t old[2*MAX_PATH]={0};DWORD len=sizeof(old),type=0;LONG result=RegQueryValueExW(h,NULL,NULL,&type,(BYTE*)old,&len);RegCloseKey(h);
        if(result==ERROR_SUCCESS && type==REG_SZ && len>=sizeof(wchar_t) && len<=sizeof(old) && old[len/sizeof(wchar_t)-1]==0 && !_wcsicmp(old,command.c_str()))return;
    }
    setKey(key,NULL,L"URL:EPIKBLOX Player");setKey(key,L"URL Protocol",L"");setKey(key+L"\\DefaultIcon",NULL,L"\""+exe+L"\",0");
    setKey(key+L"\\shell\\open\\command",NULL,command);SHChangeNotify(SHCNE_ASSOCCHANGED,SHCNF_IDLIST,0,0);
}
}
#endif
