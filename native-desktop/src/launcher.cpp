#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <filesystem>
#include "routes.hpp"
namespace fs=std::filesystem;
std::wstring quote(const std::wstring&s){std::wstring r=L"\"";size_t n=0;for(auto c:s){if(c==L'\\'){n++;continue;}r.append(c==L'"'?n*2+1:n,L'\\');n=0;r+=c;}r.append(n*2,L'\\');return r+L"\"";}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,LPWSTR,int){
 SetCurrentProcessExplicitAppUserModelID(L"EpikBlox.Client");
 wchar_t own[32768],version[40];GetModuleFileNameW(nullptr,own,32768);auto root=fs::path(own).parent_path();
 GetPrivateProfileStringW(L"client",L"version",L"",version,40,(root/L"current.ini").c_str());std::wstring v=version;
 if(v.empty()||v.size()>24||v.find_first_not_of(L"0123456789.")!=std::wstring::npos)return MessageBoxW(nullptr,L"Run the EpikBlox installer to repair the app.",L"EpikBlox",MB_ICONERROR),1;
 auto dir=root/L"versions"/v,exe=dir/L"EpikBlox.exe";std::wstring command=quote(exe.wstring());int count=0;auto args=CommandLineToArgvW(GetCommandLineW(),&count);
 for(int i=1;i<count;i++){std::wstring u=args[i];if(u.size()>512)continue;std::string narrow(u.begin(),u.end());if(epik::launch(narrow))command+=L" "+quote(u);}LocalFree(args);
 STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={};if(!CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,FALSE,0,nullptr,dir.c_str(),&si,&pi))return MessageBoxW(nullptr,L"EpikBlox could not start. Run the installer to repair the app.",L"EpikBlox",MB_ICONERROR),2;
 CloseHandle(pi.hThread);CloseHandle(pi.hProcess);return 0;
}
