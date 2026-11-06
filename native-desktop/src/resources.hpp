#pragma once
#include "platform.hpp"
#include <mutex>

class FileSlice final:public IStream{
 LONG refs=1;HANDLE file=INVALID_HANDLE_VALUE;ULONGLONG first=0,length=0,at=0;std::mutex mutex;
 public:
 FileSlice(const fs::path&p,ULONGLONG start,ULONGLONG size):first(start),length(size){file=CreateFileW(p.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);}
 ~FileSlice(){if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);}
 bool valid()const{return file!=INVALID_HANDLE_VALUE;}
 HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void**out)override{if(!out)return E_POINTER;*out=nullptr;if(id==IID_IUnknown||id==IID_IStream||id==IID_ISequentialStream){*out=static_cast<IStream*>(this);AddRef();return S_OK;}return E_NOINTERFACE;}
 ULONG STDMETHODCALLTYPE AddRef()override{return InterlockedIncrement(&refs);}ULONG STDMETHODCALLTYPE Release()override{ULONG n=InterlockedDecrement(&refs);if(!n)delete this;return n;}
 HRESULT STDMETHODCALLTYPE Read(void*out,ULONG wanted,ULONG*read)override{std::lock_guard<std::mutex>lock(mutex);if(read)*read=0;if(wanted&&!out)return STG_E_INVALIDPOINTER;auto n=(DWORD)std::min<ULONGLONG>(wanted,length-at);LARGE_INTEGER pos;pos.QuadPart=first+at;DWORD actual=0;if(!SetFilePointerEx(file,pos,nullptr,FILE_BEGIN)||!ReadFile(file,out,n,&actual,nullptr))return STG_E_READFAULT;at+=actual;if(read)*read=actual;return actual==wanted?S_OK:S_FALSE;}
 HRESULT STDMETHODCALLTYPE Seek(LARGE_INTEGER delta,DWORD origin,ULARGE_INTEGER*out)override{std::lock_guard<std::mutex>lock(mutex);LONGLONG base=origin==STREAM_SEEK_SET?0:origin==STREAM_SEEK_CUR?at:origin==STREAM_SEEK_END?length:-1;if(base<0||delta.QuadPart< -base||delta.QuadPart>(LONGLONG)length-base)return STG_E_INVALIDFUNCTION;at=base+delta.QuadPart;if(out)out->QuadPart=at;return S_OK;}
 HRESULT STDMETHODCALLTYPE Stat(STATSTG*s,DWORD)override{if(!s)return STG_E_INVALIDPOINTER;*s={};s->type=STGTY_STREAM;s->cbSize.QuadPart=length;s->grfMode=STGM_READ;return S_OK;}
 HRESULT STDMETHODCALLTYPE Write(const void*,ULONG,ULONG*)override{return STG_E_ACCESSDENIED;}HRESULT STDMETHODCALLTYPE SetSize(ULARGE_INTEGER)override{return STG_E_ACCESSDENIED;}
 HRESULT STDMETHODCALLTYPE CopyTo(IStream*,ULARGE_INTEGER,ULARGE_INTEGER*,ULARGE_INTEGER*)override{return E_NOTIMPL;}
 HRESULT STDMETHODCALLTYPE Commit(DWORD)override{return S_OK;}HRESULT STDMETHODCALLTYPE Revert()override{return E_NOTIMPL;}
 HRESULT STDMETHODCALLTYPE LockRegion(ULARGE_INTEGER,ULARGE_INTEGER,DWORD)override{return E_NOTIMPL;}HRESULT STDMETHODCALLTYPE UnlockRegion(ULARGE_INTEGER,ULARGE_INTEGER,DWORD)override{return E_NOTIMPL;}
 HRESULT STDMETHODCALLTYPE Clone(IStream**)override{return E_NOTIMPL;}
};
struct GameResources{
 fs::path root;json manifest;std::string gameHTML;
 void load(const fs::path&p){root=p;manifest=readJSON(root/L"manifest.json");std::ifstream f(root/L"app-game.html",std::ios::binary);gameHTML.assign(std::istreambuf_iterator<char>(f),{});if(!manifest.contains("files")||gameHTML.find("data-game=\"crossroads\"")==std::string::npos)throw std::runtime_error("The installed game files are incomplete.");}
 static void response(ICoreWebView2Environment*env,ICoreWebView2WebResourceRequestedEventArgs*a,IStream*stream,int status,const std::wstring&headers){Ptr<ICoreWebView2WebResourceResponse>r;env->CreateWebResourceResponse(stream,status,status==200?L"OK":status==206?L"Partial Content":status==304?L"Not Modified":status==416?L"Range Not Satisfiable":L"Not Found",headers.c_str(),r.out());if(r)a->put_Response(r.get());}
 static void text(ICoreWebView2Environment*env,ICoreWebView2WebResourceRequestedEventArgs*a,const std::string&body,bool head,int status=200){Ptr<IStream>stream(head?nullptr:SHCreateMemStream(reinterpret_cast<const BYTE*>(body.data()),(UINT)body.size()));response(env,a,stream.get(),status,L"Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n");}
 bool serve(ICoreWebView2Environment*env,ICoreWebView2WebResourceRequestedEventArgs*a,bool playing){
  Ptr<ICoreWebView2WebResourceRequest>request;a->get_Request(request.out());LPWSTR raw=nullptr;request->get_Uri(&raw);auto url=utf8(take(raw));request->get_Method(&raw);auto method=take(raw);if(!epik::own(url)||(method!=L"GET"&&method!=L"HEAD"))return false;
  auto key=epik::asset(url);if(!key)return false;bool head=method==L"HEAD";
  if(auto route=epik::gameRoute(url)){auto html=gameHTML;auto at=html.find("data-game=\"crossroads\"");html.replace(at,22,route->attribute+"=\""+route->id+"\"");text(env,a,html,head);return true;}
  std::string fileKey=*key;if(fileKey=="/build"||fileKey=="/build/"||fileKey=="/new/build"||fileKey=="/new/build/"||fileKey=="/new/build/index.html")fileKey="/build/index.html";
  if(!playing&&fileKey!="/build/index.html")return false;
  if(fileKey.rfind("/api/",0)==0||fileKey.rfind("/download/",0)==0||fileKey.rfind("/native",0)==0)return false;
  if(fileKey.rfind("/new/build/",0)==0)fileKey=fileKey.substr(4);
  if(!manifest["files"].contains(fileKey))return false;
  const auto&entry=manifest["files"][fileKey];auto file=root/wide(fileKey.substr(1));std::error_code ec;auto size=fs::file_size(file,ec);
  if(ec||size!=entry.value("size",uint64_t(-1))){text(env,a,"Installed game file missing. Reinstall EpikBlox to repair it.",head,404);return true;}
  Ptr<ICoreWebView2HttpRequestHeaders>reqHeaders;request->get_Headers(reqHeaders.out());
  auto header=[&](LPCWSTR name){LPWSTR value=nullptr;if(reqHeaders)reqHeaders->GetHeader(name,&value);return utf8(take(value));};
  auto etag="\"0.3.5-"+entry.value("sha256",std::string())+"\"";
  auto headers=L"Content-Type: "+wide(entry.value("type",std::string("application/octet-stream")))+L"\r\nX-Content-Type-Options: nosniff\r\nCache-Control: private, max-age=0, must-revalidate\r\nAccept-Ranges: bytes\r\nETag: "+wide(etag)+L"\r\n";
  if(header(L"If-None-Match")==etag){response(env,a,nullptr,304,headers);return true;}
  auto rangeHeader=header(L"Range"),ifRange=header(L"If-Range");if(!ifRange.empty()&&ifRange!=etag)rangeHeader.clear();auto range=epik::range(rangeHeader,size);
  if(!range){response(env,a,nullptr,416,headers+L"Content-Range: bytes */"+std::to_wstring(size)+L"\r\n");return true;}
  headers+=L"Content-Length: "+std::to_wstring(range->length)+L"\r\n";
  if(range->partial)headers+=L"Content-Range: bytes "+std::to_wstring(range->start)+L"-"+std::to_wstring(range->start+range->length-1)+L"/"+std::to_wstring(size)+L"\r\n";
  Ptr<IStream>stream;if(!head&&size){auto slice=new FileSlice(file,range->start,range->length);if(!slice->valid()){slice->Release();text(env,a,"Game file unavailable.",head,404);return true;}stream.p=slice;}
  response(env,a,stream.get(),range->partial?206:200,headers);return true;
 }
};
