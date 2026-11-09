// EpikBlox Discord IPC bridge. No user token, bot token, HTTP server or browser.
// Activity is supplied by our parent process in a bounded, atomically replaced file.
#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#include <windows.h>
#include <shellapi.h>
#include <string>
#include <vector>
#include <cstdint>
#include <fstream>
#include "../../native-rust/c/discord_activity.h"
static HANDLE pipeHandle=INVALID_HANDLE_VALUE;
static bool transfer(void *data,DWORD bytes,bool writing){
 OVERLAPPED ov={};ov.hEvent=CreateEventW(nullptr,TRUE,FALSE,nullptr);if(!ov.hEvent)return false;
 DWORD count=0;BOOL ok=writing?WriteFile(pipeHandle,data,bytes,&count,&ov):ReadFile(pipeHandle,data,bytes,&count,&ov);
 if(!ok&&GetLastError()==ERROR_IO_PENDING){if(WaitForSingleObject(ov.hEvent,1000)==WAIT_OBJECT_0)ok=GetOverlappedResult(pipeHandle,&ov,&count,FALSE);else{CancelIoEx(pipeHandle,&ov);WaitForSingleObject(ov.hEvent,INFINITE);ok=FALSE;}}
 CloseHandle(ov.hEvent);return ok&&count==bytes;
}
static bool frame(uint32_t opcode,const std::string &payload){
 if(payload.size()>16384)return false;
 std::vector<char> bytes(8+payload.size());uint32_t n=(uint32_t)payload.size();memcpy(bytes.data(),&opcode,4);memcpy(bytes.data()+4,&n,4);memcpy(bytes.data()+8,payload.data(),n);
 return transfer(bytes.data(),(DWORD)bytes.size(),true);
}
static std::string readFile(const std::wstring &path){
 HANDLE f=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
 if(f==INVALID_HANDLE_VALUE)return "";DWORD size=GetFileSize(f,nullptr),got=0;std::string value;
 if(size>0&&size<=16000){value.resize(size);if(!ReadFile(f,value.data(),size,&got,nullptr)||got!=size)value.clear();}CloseHandle(f);return value;
}
static void status(const std::wstring &path,const char *value){
 HANDLE f=CreateFileW(path.c_str(),GENERIC_WRITE,FILE_SHARE_READ,nullptr,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,nullptr);
 if(f!=INVALID_HANDLE_VALUE){DWORD written;WriteFile(f,value,(DWORD)strlen(value),&written,nullptr);CloseHandle(f);}
}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int){
 int argc=0;LPWSTR *argv=CommandLineToArgvW(GetCommandLineW(),&argc);if(argc!=3){if(argv)LocalFree(argv);return 2;}
 wchar_t *end=nullptr;unsigned long parentId=wcstoul(argv[1],&end,10);std::wstring activityPath=argv[2];bool valid=parentId>0&&end&&!*end&&activityPath.size()<32700;LocalFree(argv);if(!valid)return 2;
 HANDLE parent=OpenProcess(SYNCHRONIZE,FALSE,(DWORD)parentId);if(!parent)return 3;
 const auto statePath=activityPath+L".status";uint64_t lastSend=0,retryAt=0;std::string last,buffer;bool ready=false;unsigned nonce=0;
 auto disconnect=[&](){if(pipeHandle!=INVALID_HANDLE_VALUE)CloseHandle(pipeHandle);pipeHandle=INVALID_HANDLE_VALUE;ready=false;last.clear();buffer.clear();retryAt=GetTickCount64()+5000;status(statePath,"Waiting for Discord desktop");};
 status(statePath,"Waiting for Discord desktop");
 while(WaitForSingleObject(parent,0)==WAIT_TIMEOUT){
  const uint64_t now=GetTickCount64();std::string activity=readFile(activityPath);
  if(activity.empty()){Sleep(200);continue;}
  if(activity!="null")activity=EPIK_DISCORD_ACTIVITY;
  if(pipeHandle==INVALID_HANDLE_VALUE&&now>=retryAt&&activity!="null"){
   for(int i=0;i<10;i++){std::wstring name=L"\\\\?\\pipe\\discord-ipc-"+std::to_wstring(i);pipeHandle=CreateFileW(name.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,FILE_FLAG_OVERLAPPED,nullptr);if(pipeHandle!=INVALID_HANDLE_VALUE)break;}
   if(pipeHandle!=INVALID_HANDLE_VALUE){if(!frame(0,"{\"v\":1,\"client_id\":\"1563767870075314176\"}"))disconnect();}else retryAt=now+5000;
  }
  if(pipeHandle!=INVALID_HANDLE_VALUE){
   DWORD available=0;if(!PeekNamedPipe(pipeHandle,nullptr,0,nullptr,&available,nullptr)){disconnect();continue;}
   if(available){if(available>32768||buffer.size()+available>32768){disconnect();continue;}std::string part(available,'\0');if(!transfer(part.data(),available,false)){disconnect();continue;}buffer+=part;}
   while(buffer.size()>=8&&pipeHandle!=INVALID_HANDLE_VALUE){uint32_t op=0,n=0;memcpy(&op,buffer.data(),4);memcpy(&n,buffer.data()+4,4);if(n>16384){disconnect();break;}if(buffer.size()<8+n)break;std::string payload=buffer.substr(8,n);buffer.erase(0,8+n);
    if(op==2){disconnect();break;}if(op==3){if(!frame(4,payload))disconnect();continue;}
    if(op==1){if(payload.find("READY")!=std::string::npos){ready=true;status(statePath,"Connected to Discord");}
     else if(payload.find("ERROR")!=std::string::npos)status(statePath,"Discord rejected the activity");
     else if(payload.find("SET_ACTIVITY")!=std::string::npos)status(statePath,activity=="null"?"Disabled":"Connected to Discord");}
   }
   if(ready&&activity!=last&&(activity=="null"||last.empty()||now-lastSend>=15000)){
    std::string request="{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":"+std::to_string(parentId)+",\"activity\":"+activity+"},\"nonce\":\""+std::to_string(++nonce)+"\"}";
    if(frame(1,request)){last=activity;lastSend=now;}else disconnect();
   }
  }
  Sleep(200);
 }
 if(pipeHandle!=INVALID_HANDLE_VALUE){frame(1,"{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":"+std::to_string(parentId)+",\"activity\":null},\"nonce\":\"close\"}");CloseHandle(pipeHandle);}
 CloseHandle(parent);DeleteFileW(activityPath.c_str());DeleteFileW(statePath.c_str());return 0;
}
