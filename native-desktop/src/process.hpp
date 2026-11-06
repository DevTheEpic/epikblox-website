#pragma once
// Private anonymous pipes. No credential files, localhost HTTP listener, or token arguments.
#include <string>
#include <vector>
#include <deque>
#include <mutex>
#include <thread>
#include <condition_variable>
#include <atomic>
#include <filesystem>
#include <stdexcept>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <unistd.h>
#include <sys/wait.h>
#include <signal.h>
#include <fcntl.h>
#endif
namespace epikproc {
#ifdef _WIN32
inline std::wstring quote(const std::wstring&s){std::wstring out=L"\"";size_t n=0;for(auto c:s){if(c==L'\\'){n++;continue;}out.append(n*(c==L'"'?2:1)+(c==L'"'?1:0),L'\\');n=0;out+=c;}out.append(n*2,L'\\');return out+L"\"";}
#endif
class Child {
  std::mutex mutex;std::condition_variable changed;std::deque<std::string> incoming,outgoing;
  std::thread reader,writer;std::atomic<bool> stopped{true};size_t incomingBytes=0;
#ifdef _WIN32
  HANDLE process=nullptr,job=nullptr,in=nullptr,out=nullptr;
#else
  pid_t process=-1;int in=-1,out=-1;
#endif
  void readLoop(){char buffer[8192];std::string pending;
    while(!stopped){
#ifdef _WIN32
      DWORD n=0;if(!ReadFile(out,buffer,sizeof(buffer),&n,nullptr)||!n)break;
#else
      auto n=read(out,buffer,sizeof(buffer));if(n<=0)break;
#endif
      pending.append(buffer,n);if(pending.size()>8*1024*1024)break;
      size_t end;while((end=pending.find('\n'))!=std::string::npos){auto line=pending.substr(0,end);pending.erase(0,end+1);std::lock_guard<std::mutex> lock(mutex);if(incomingBytes+line.size()>16*1024*1024){stopped=true;break;}incomingBytes+=line.size();incoming.push_back(std::move(line));}
    }stopped=true;changed.notify_all();
  }
  void writeLoop(){while(!stopped){std::string line;{std::unique_lock<std::mutex> lock(mutex);changed.wait(lock,[&]{return stopped||!outgoing.empty();});if(stopped)break;line=std::move(outgoing.front());outgoing.pop_front();}line+='\n';size_t offset=0;while(offset<line.size()&&!stopped){
#ifdef _WIN32
      DWORD n=0;if(!WriteFile(in,line.data()+offset,DWORD(line.size()-offset),&n,nullptr)||!n){stopped=true;break;}
#else
      auto n=write(in,line.data()+offset,line.size()-offset);if(n<=0){stopped=true;break;}
#endif
      offset+=n;
    }}}
public:
  Child()=default;Child(const Child&)=delete;~Child(){close();}
  bool alive()const{return !stopped;}
  bool start(const std::filesystem::path&exe,const std::vector<std::filesystem::path>&args){close();
#ifdef _WIN32
    SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};HANDLE childIn=nullptr,childOut=nullptr;
    if(!CreatePipe(&childIn,&in,&sa,0)||!CreatePipe(&out,&childOut,&sa,0)){if(childIn)CloseHandle(childIn);if(childOut)CloseHandle(childOut);close();return false;}
    SetHandleInformation(in,HANDLE_FLAG_INHERIT,0);SetHandleInformation(out,HANDLE_FLAG_INHERIT,0);
    HANDLE null=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,nullptr);
    STARTUPINFOEXW si{};si.StartupInfo.cb=sizeof(si);si.StartupInfo.dwFlags=STARTF_USESTDHANDLES|STARTF_USESHOWWINDOW;si.StartupInfo.wShowWindow=SW_SHOWNORMAL;
    si.StartupInfo.hStdInput=childIn;si.StartupInfo.hStdOutput=childOut;si.StartupInfo.hStdError=null;
    SIZE_T bytes=0;InitializeProcThreadAttributeList(nullptr,1,0,&bytes);std::vector<char>storage(bytes);si.lpAttributeList=(LPPROC_THREAD_ATTRIBUTE_LIST)storage.data();
    HANDLE handles[]={childIn,childOut,null};bool attributes=InitializeProcThreadAttributeList(si.lpAttributeList,1,0,&bytes)&&UpdateProcThreadAttribute(si.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,handles,sizeof(handles),nullptr,nullptr);
    std::wstring command=quote(exe.wstring());for(const auto&a:args)command+=L" "+quote(a.wstring());PROCESS_INFORMATION pi{};
    bool ok=attributes&&CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|CREATE_SUSPENDED|EXTENDED_STARTUPINFO_PRESENT,nullptr,exe.parent_path().c_str(),&si.StartupInfo,&pi);
    if(attributes)DeleteProcThreadAttributeList(si.lpAttributeList);CloseHandle(childIn);CloseHandle(childOut);CloseHandle(null);
    if(!ok){close();return false;}process=pi.hProcess;
    job=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if(!job||!SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits,sizeof(limits))||!AssignProcessToJobObject(job,process)){TerminateProcess(process,1);CloseHandle(pi.hThread);close();return false;}
    ResumeThread(pi.hThread);CloseHandle(pi.hThread);
#else
    signal(SIGPIPE,SIG_IGN);int a[2],b[2];if(pipe(a))return false;if(pipe(b)){::close(a[0]);::close(a[1]);return false;}
    process=fork();if(process==0){dup2(a[0],STDIN_FILENO);dup2(b[1],STDOUT_FILENO);::close(a[0]);::close(a[1]);::close(b[0]);::close(b[1]);std::vector<std::string>str{exe.string()};for(auto&arg:args)str.push_back(arg.string());std::vector<char*>argv;for(auto&s:str)argv.push_back(s.data());argv.push_back(nullptr);execv(exe.c_str(),argv.data());_exit(127);}
    ::close(a[0]);::close(b[1]);if(process<0){::close(a[1]);::close(b[0]);return false;}in=a[1];out=b[0];
#endif
    stopped=false;reader=std::thread([this]{readLoop();});writer=std::thread([this]{writeLoop();});return true;
  }
  bool send(std::string line){if(stopped||line.size()>32768)return false;std::lock_guard<std::mutex> lock(mutex);if(outgoing.size()>=64)return false;outgoing.push_back(std::move(line));changed.notify_one();return true;}
  std::vector<std::string> drain(){std::lock_guard<std::mutex> lock(mutex);std::vector<std::string> result;while(!incoming.empty()){result.push_back(std::move(incoming.front()));incoming.pop_front();}incomingBytes=0;return result;}
  void close(){stopped=true;changed.notify_all();
#ifdef _WIN32
    if(job){CloseHandle(job);job=nullptr;}if(process){if(WaitForSingleObject(process,100)!=WAIT_OBJECT_0)TerminateProcess(process,1);WaitForSingleObject(process,2000);CloseHandle(process);process=nullptr;}
#else
    if(process>0){kill(process,SIGTERM);for(int i=0;i<10;i++){if(waitpid(process,nullptr,WNOHANG)==process){process=-1;break;}usleep(10000);}if(process>0){kill(process,SIGKILL);waitpid(process,nullptr,0);process=-1;}}
#endif
    if(writer.joinable())writer.join();if(reader.joinable())reader.join();
#ifdef _WIN32
    if(in)CloseHandle(in);if(out)CloseHandle(out);in=out=nullptr;
#else
    if(in>=0)::close(in);if(out>=0)::close(out);in=out=-1;
#endif
    std::lock_guard<std::mutex> lock(mutex);incoming.clear();outgoing.clear();incomingBytes=0;
  }
};
}
