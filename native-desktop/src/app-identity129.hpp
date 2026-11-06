#pragma once
#include <shlobj.h>
#include <propsys.h>
#include <filesystem>
#include <string>
#include <cwctype>
namespace epikidentity {
namespace fs=std::filesystem;
inline constexpr wchar_t id[]=L"EpikBlox.Client";
inline constexpr PROPERTYKEY property(DWORD pid){return {{0x9f4c2855,0x9f79,0x4b39,{0xa8,0xd0,0xe1,0xd4,0x2d,0xe1,0xd5,0xf3}},pid};}
inline bool put(IPropertyStore* store,DWORD pid,const std::wstring& text){PROPVARIANT v{};v.vt=VT_LPWSTR;v.pwszVal=const_cast<wchar_t*>(text.c_str());return SUCCEEDED(store->SetValue(property(pid),v));}
inline std::wstring folded(fs::path path){auto s=path.lexically_normal().wstring();for(auto&c:s)c=std::towlower(c);return s;}
// Only repair shortcuts into this installation; never change unrelated pins.
inline bool owned(const fs::path& target,const fs::path& root){
 if(!target.is_absolute())return false;
 if(folded(target)==folded(root/L"EpikBloxClient.exe"))return true;
 auto parent=target.parent_path();auto version=parent.filename().wstring();
 return folded(target.filename())==L"epikblox.exe"&&folded(parent.parent_path())==folded(root/L"versions")&&!version.empty()&&version.find_first_not_of(L"0123456789.")==std::wstring::npos;
}
inline void window(HWND window,const fs::path& root){
 IPropertyStore* store=nullptr;if(FAILED(SHGetPropertyStoreForWindow(window,IID_IPropertyStore,reinterpret_cast<void**>(&store))))return;
 auto launcher=root/L"EpikBloxClient.exe";
 put(store,2,L"\""+launcher.wstring()+L"\"");put(store,4,L"EpikBlox");put(store,3,launcher.wstring()+L",0");put(store,5,id);store->Release();
}
inline void shortcut(const fs::path& linkPath,const fs::path& root){
 IShellLinkW* link=nullptr;if(FAILED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_IShellLinkW,reinterpret_cast<void**>(&link))))return;
 IPersistFile* file=nullptr;IPropertyStore* store=nullptr;
 if(SUCCEEDED(link->QueryInterface(IID_IPersistFile,reinterpret_cast<void**>(&file)))&&SUCCEEDED(file->Load(linkPath.c_str(),STGM_READWRITE))){
  wchar_t target[32768]{};
  if(SUCCEEDED(link->GetPath(target,32768,nullptr,SLGP_RAWPATH))&&owned(fs::path(target),root)&&SUCCEEDED(link->QueryInterface(IID_IPropertyStore,reinterpret_cast<void**>(&store)))){
   auto launcher=root/L"EpikBloxClient.exe";
   if(SUCCEEDED(link->SetPath(launcher.c_str()))&&SUCCEEDED(link->SetWorkingDirectory(root.c_str()))&&SUCCEEDED(link->SetIconLocation(launcher.c_str(),0))&&put(store,5,id)&&SUCCEEDED(store->Commit())&&SUCCEEDED(file->Save(linkPath.c_str(),TRUE)))SHChangeNotify(SHCNE_UPDATEITEM,SHCNF_PATHW,linkPath.c_str(),nullptr);
  }
 }
 if(store)store->Release();if(file)file->Release();link->Release();
}
inline fs::path folder(REFKNOWNFOLDERID id){PWSTR value=nullptr;if(FAILED(SHGetKnownFolderPath(id,0,nullptr,&value)))return {};fs::path p(value);CoTaskMemFree(value);return p;}
inline void repair(const fs::path& root){
 if(!fs::is_regular_file(root/L"EpikBloxClient.exe"))return;
 for(auto dir:{folder(FOLDERID_Desktop),folder(FOLDERID_Programs),folder(FOLDERID_Programs)/L"EpikBlox",folder(FOLDERID_RoamingAppData)/L"Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar"}){
  std::error_code ec;if(dir.empty()||!fs::is_directory(dir,ec))continue;
  for(auto it=fs::directory_iterator(dir,fs::directory_options::skip_permission_denied,ec);!ec&&it!=fs::directory_iterator();it.increment(ec))if(folded(it->path().extension())==L".lnk")shortcut(it->path(),root);
 }
}
}
