#include "process.hpp"
#include "platform.hpp"
#include "patch-bootstrap120.h"
int WINAPI wWinMain(HINSTANCE,HINSTANCE,LPWSTR,int){
 HANDLE mutex=CreateMutexW(nullptr,FALSE,L"Local\\EpikBloxFileUpdate120");if(!mutex||GetLastError()==ERROR_ALREADY_EXISTS){if(mutex)CloseHandle(mutex);return 1;}
 int result=1;try{
  PWSTR local=nullptr;SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local);auto root=fs::path(take(local))/L"EpikBloxClient";wchar_t version[40];GetPrivateProfileStringW(L"client",L"version",L"",version,40,(root/L"current.ini").c_str());std::wstring v=version;
  if(!std::regex_match(v,std::wregex(L"(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})")))throw std::runtime_error("Invalid installed app");
  auto runtime=root/L"versions"/v/L"EpikRuntime.exe",cache=root/L"Cache"/(L"transition120-"+std::to_wstring(GetCurrentProcessId()));fs::create_directories(cache);
  {std::ofstream f(cache/L"updater.cjs",std::ios::binary);f<<PATCH_UPDATER120;if(!f)throw std::runtime_error("Cannot prepare update");}
  {std::ofstream f(cache/L"release.json",std::ios::binary);f<<PATCH_FEED120;if(!f)throw std::runtime_error("Cannot prepare release");}
  epikproc::Child worker;if(!worker.start(runtime,{cache/L"updater.cjs",L"--pinned-feed",cache/L"release.json"}))throw std::runtime_error("Cannot run updater");
  auto deadline=GetTickCount64()+30*60*1000;unsigned ended=0;bool done=false;
  while(GetTickCount64()<deadline&&!done){for(const auto&line:worker.drain()){auto m=json::parse(line,nullptr,false);if(!m.is_object())continue;auto type=m.value("type",std::string());if(type=="error")done=true;else if(type=="current"||(type=="ready"&&m.value("activated",false))){result=0;done=true;}}if(!worker.alive()&&++ended>2)done=true;Sleep(30);}
  worker.close();
 }catch(...){result=1;}CloseHandle(mutex);return result;
}
