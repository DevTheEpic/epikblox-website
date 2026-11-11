#ifndef EPIKBLOX_CLASSIC_LOGIN_H
#define EPIKBLOX_CLASSIC_LOGIN_H
#include "ClassicWindow.h"
#include "ClassicDialogs.h"
#include <shlobj.h>
#include <string>
#include <fstream>

namespace ClassicLogin {
struct Form {
    HANDLE process, job, output;
    std::wstring user, home;
    bool checking, dirty, allowGuest;
    Form():process(NULL),job(NULL),output(NULL),checking(false),dirty(false),allowGuest(true){}
    void stop() {
        if(job){CloseHandle(job);job=NULL;}
        if(process){CloseHandle(process);process=NULL;}
        if(output){CloseHandle(output);output=NULL;}
    }
    ~Form(){stop();}
};
static bool writeField(HANDLE out,const wchar_t* text) {
    DWORD count=(DWORD)wcslen(text),sent=0;
    return WriteFile(out,&count,sizeof(count),&sent,NULL) && sent==sizeof(count) &&
        (!count || (WriteFile(out,text,count*sizeof(wchar_t),&sent,NULL) && sent==count*sizeof(wchar_t)));
}
static bool start(HWND window,Form& form,bool stored) {
    form.stop();
    wchar_t path[MAX_PATH],name[256]={0},password[129]={0},factor[17]={0};
    GetDlgItemTextW(window,4881,name,256);
    if(!stored){
        GetDlgItemTextW(window,4882,password,129);GetDlgItemTextW(window,4883,factor,17);
        if(!name[0] || !password[0]){SetDlgItemTextW(window,4884,L"Enter your username and password.");return false;}
    }
    GetModuleFileNameW(NULL,path,MAX_PATH);wchar_t* slash=wcsrchr(path,L'\\');if(!slash)return false;*slash=0;
    std::wstring exe=std::wstring(path)+L"\\EpikbloxAvatar.exe";
    std::wstring args=L"\""+exe+(stored?L"\" --account-status":L"\" --account-signin");
    SECURITY_ATTRIBUTES sa={sizeof(sa),NULL,TRUE};HANDLE input=NULL,writer=NULL,out=NULL;
    if(!CreatePipe(&input,&writer,&sa,4096))return false;
    if(!CreatePipe(&form.output,&out,&sa,8192)){CloseHandle(input);CloseHandle(writer);return false;}
    SetHandleInformation(form.output,HANDLE_FLAG_INHERIT,0);SetHandleInformation(writer,HANDLE_FLAG_INHERIT,0);
    STARTUPINFOW si={sizeof(si)};si.dwFlags=STARTF_USESTDHANDLES;si.hStdInput=input;si.hStdOutput=out;si.hStdError=out;
    PROCESS_INFORMATION pi={0};BOOL ok=CreateProcessW(exe.c_str(),&args[0],NULL,NULL,TRUE,CREATE_SUSPENDED|CREATE_NO_WINDOW,NULL,path,&si,&pi);
    CloseHandle(input);CloseHandle(out);
    if(ok){
        form.process=pi.hProcess;form.job=CreateJobObjectW(NULL,NULL);
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits={0};limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if(form.job&&SetInformationJobObject(form.job,JobObjectExtendedLimitInformation,&limits,sizeof(limits)))
            AssignProcessToJobObject(form.job,pi.hProcess);
        ResumeThread(pi.hThread);CloseHandle(pi.hThread);
        if(!stored)ok=writeField(writer,name)&&writeField(writer,password)&&writeField(writer,factor);
    }
    SecureZeroMemory(password,sizeof(password));SecureZeroMemory(factor,sizeof(factor));CloseHandle(writer);
    if(!ok){form.stop();SetDlgItemTextW(window,4884,L"The sign-in service could not start. Try again.");return false;}
    form.checking=stored;
    SetDlgItemTextW(window,4884,stored?L"Checking your saved sign-in...":L"Signing in...");
    EnableWindow(GetDlgItem(window,IDOK),stored);
    SetTimer(window,1,50,NULL);return true;
}
static INT_PTR CALLBACK handle(HWND window,UINT msg,WPARAM w,LPARAM l) {
    Form* form=(Form*)GetWindowLongPtr(window,GWLP_USERDATA);
    if(msg==WM_INITDIALOG){
        form=(Form*)l;SetWindowLongPtr(window,GWLP_USERDATA,(LONG_PTR)form);
        if(!form->allowGuest)ShowWindow(GetDlgItem(window,4885),SW_HIDE);
        SetDlgItemTextW(window,4886,GetEnvironmentVariableW(L"EPIKBLOX_ROLE",NULL,0)?L"Sign in to EPIKBLOX Player":L"Sign in to EPIKBLOX Studio");
        SendMessageW(window,WM_SETICON,ICON_SMALL,(LPARAM)AfxGetApp()->LoadIcon(128));
        SendMessageW(GetDlgItem(window,4881),EM_SETLIMITTEXT,254,0);SendMessageW(GetDlgItem(window,4882),EM_SETLIMITTEXT,128,0);
        SendMessageW(GetDlgItem(window,4883),EM_SETLIMITTEXT,16,0);
        wchar_t local[MAX_PATH];if(SUCCEEDED(SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,local))){
            form->home=std::wstring(local)+L"\\Epikblox\\ClassicStudio";
            std::ifstream file((form->home+L"\\account.txt").c_str());std::string previous;std::getline(file,previous);
            if(previous.size()<=32)SetDlgItemTextA(window,4881,previous.c_str());
            if(GetFileAttributesW((form->home+L"\\cloud-session.bin").c_str())!=INVALID_FILE_ATTRIBUTES)PostMessageW(window,WM_APP+1,0,0);
        }
        form->dirty=false;ClassicWindow::timing("login-visible");return TRUE;
    }
    if(!form)return FALSE;
    if(msg==WM_APP+1){if(!form->dirty)start(window,*form,true);return TRUE;}
    if(msg==WM_COMMAND){
        if(HIWORD(w)==EN_CHANGE){form->dirty=true;return FALSE;}
        if(LOWORD(w)==4885 && form->allowGuest){form->stop();form->user.clear();ClassicDialogs::finish(window,IDOK);return TRUE;}
        if(LOWORD(w)==IDCANCEL){form->stop();ClassicDialogs::finish(window,IDCANCEL);return TRUE;}
        if(LOWORD(w)==IDOK){if(!form->process || form->checking)start(window,*form,false);return TRUE;}
    }
    if(msg==WM_CLOSE){form->stop();ClassicDialogs::finish(window,IDCANCEL);return TRUE;}
    if(msg==WM_TIMER && form->process && WaitForSingleObject(form->process,0)==WAIT_OBJECT_0){
        char buffer[4096]={0};DWORD size=0,count=0;
        if(PeekNamedPipe(form->output,NULL,0,NULL,&size,NULL)&&size)ReadFile(form->output,buffer,size<4095?size:4095,&count,NULL);
        const bool saved=form->checking;form->stop();KillTimer(window,1);EnableWindow(GetDlgItem(window,IDOK),TRUE);
        std::string result(buffer,count);
        if(result.compare(0,3,"OK\t")==0 && (!saved || !form->dirty)){
            std::string user=result.substr(3);
            if(!user.empty() && user.size()<=32 && user.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")==std::string::npos){
                form->user.assign(user.begin(),user.end());ClassicWindow::timing("login-verified");ClassicDialogs::finish(window,IDOK);return TRUE;
            }
        }
        if(saved)SetDlgItemTextW(window,4884,form->allowGuest?L"Sign in or choose Guest.":L"Sign in to access your places.");
        else{
            const std::string error=result.compare(0,6,"ERROR\t")==0?result.substr(6):"Could not sign in. Check your connection and try again.";
            wchar_t message[512]={0};MultiByteToWideChar(CP_UTF8,0,error.c_str(),-1,message,512);SetDlgItemTextW(window,4884,message);
            SetDlgItemTextW(window,IDOK,L"Try again");
        }
        return TRUE;
    }
    return FALSE;
}
static bool welcome(CString& identity,bool allowGuest=true,HWND owner=NULL) {
    Form form;form.allowGuest=allowGuest;
    INT_PTR result=ClassicDialogs::run(owner?owner:AfxGetMainWnd()->GetSafeHwnd(),4880,handle,(LPARAM)&form);
    if(result==-1)throw std::runtime_error("The sign-in window could not open.");
    identity=CString(form.user.c_str());return result==IDOK;
}
}
#endif
