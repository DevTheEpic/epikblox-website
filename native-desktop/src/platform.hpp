#pragma once
#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <objbase.h>
#include <filesystem>
#include <fstream>
#include <functional>
#include <string>
#include <vector>
#include <chrono>
#include <ctime>
#include <shlwapi.h>
#include "routes.hpp"
#include "../vendor/WebView2.h"
#include "../vendor/interface-ids.h"
#include "../vendor/json.hpp"
#include "bridge.h"
using json=nlohmann::json; namespace fs=std::filesystem;
const std::wstring SITE=L"https://epikblox-website.justusguy421.workers.dev";
const std::string VERSION="0.3.6";
std::wstring wide(const std::string&s){if(s.empty())return {};int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),(int)s.size(),nullptr,0);if(!n)return {};std::wstring r(n,0);MultiByteToWideChar(CP_UTF8,0,s.data(),(int)s.size(),r.data(),n);return r;}
std::string utf8(const std::wstring&s){if(s.empty())return {};int n=WideCharToMultiByte(CP_UTF8,0,s.data(),(int)s.size(),nullptr,0,nullptr,nullptr);std::string r(n,0);WideCharToMultiByte(CP_UTF8,0,s.data(),(int)s.size(),r.data(),n,nullptr,nullptr);return r;}
std::wstring take(LPWSTR p){std::wstring v=p?p:L"";CoTaskMemFree(p);return v;}
bool site(const std::wstring&u){return u==SITE||u.rfind(SITE+L"/",0)==0;}
bool web(const std::wstring&u){return u.rfind(L"https://",0)==0||u.rfind(L"http://",0)==0;}
std::wstring quote(const std::wstring&s){std::wstring r=L"\"";size_t slashes=0;for(wchar_t c:s){if(c==L'\\'){slashes++;continue;}if(c==L'"')r.append(slashes*2+1,L'\\');else r.append(slashes,L'\\');slashes=0;r+=c;}r.append(slashes*2,L'\\');return r+L"\"";}
std::wstring unique(){GUID id;CoCreateGuid(&id);wchar_t b[40];StringFromGUID2(id,b,40);return std::wstring(b+1,36);}
json readJSON(const fs::path&p){try{if(!fs::exists(p)||fs::file_size(p)>2097152)return json::object();std::ifstream f(p,std::ios::binary);return json::parse(f);}catch(...){return json::object();}}
bool writeJSON(const fs::path&p,const json&value){try{auto temp=p;temp+=L".tmp";{std::ofstream f(temp,std::ios::binary);if(!f)return false;f<<value.dump();if(!f)return false;}return MoveFileExW(temp.c_str(),p.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)!=0;}catch(...){return false;}}
template<class T>struct Ptr{T*p=nullptr;Ptr()=default;explicit Ptr(T*v):p(v){}Ptr(const Ptr&)=delete;Ptr(Ptr&&v):p(v.p){v.p=nullptr;}~Ptr(){if(p)p->Release();}T*get()const{return p;}T*operator->()const{return p;}T**out(){if(p)p->Release();p=nullptr;return&p;}explicit operator bool()const{return p!=nullptr;}};
template<class T,class...Args>struct Handler final:T{LONG refs=1;std::function<HRESULT(Args...)> fn;explicit Handler(std::function<HRESULT(Args...)>f):fn(std::move(f)){}HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void**out)override{if(!out)return E_POINTER;*out=nullptr;if(id==IID_IUnknown||id==interface_id<T>()){*out=static_cast<T*>(this);AddRef();return S_OK;}return E_NOINTERFACE;}ULONG STDMETHODCALLTYPE AddRef()override{return InterlockedIncrement(&refs);}ULONG STDMETHODCALLTYPE Release()override{ULONG n=InterlockedDecrement(&refs);if(!n)delete this;return n;}HRESULT STDMETHODCALLTYPE Invoke(Args...args)override{return fn(args...);}};
template<class T,class...Args,class F>Ptr<T> cb(F f){return Ptr<T>(new Handler<T,Args...>(std::function<HRESULT(Args...)>(f)));}
template<class T,class U>Ptr<T> query(U*source){T*out=nullptr;source->QueryInterface(interface_id<T>(),reinterpret_cast<void**>(&out));return Ptr<T>(out);}
struct Process{HANDLE handle=nullptr;DWORD id=0;bool active()const{return handle&&WaitForSingleObject(handle,0)==WAIT_TIMEOUT;}void release(){if(handle)CloseHandle(handle);handle=nullptr;id=0;}};
Process spawn(const fs::path&exe,const std::vector<std::wstring>&args,bool hidden=false){std::wstring command=quote(exe.wstring());for(const auto&a:args)command+=L" "+quote(a);STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={};si.dwFlags=STARTF_USESHOWWINDOW;si.wShowWindow=hidden?SW_HIDE:SW_SHOWNORMAL;Process out;if(CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,FALSE,hidden?CREATE_NO_WINDOW:0,nullptr,exe.parent_path().c_str(),&si,&pi)){CloseHandle(pi.hThread);out={pi.hProcess,pi.dwProcessId};}return out;}
