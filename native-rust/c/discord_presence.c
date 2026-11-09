#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "discord_activity.h"

#ifndef EPIK_DISCORD_PIPE
#define EPIK_DISCORD_PIPE "\\\\.\\pipe\\discord-ipc-"
#endif

static HANDLE presenceStop, presenceThread;
static DWORD presenceGamePid;
static const char* activity=EPIK_DISCORD_ACTIVITY;
static BOOL ipcTransfer(HANDLE pipe,void* bytes,DWORD length,BOOL writeMode)
{
    DWORD count=0;
    OVERLAPPED op;
    BOOL ok;
    memset(&op,0,sizeof(op));
    op.hEvent=CreateEvent(NULL,TRUE,FALSE,NULL);
    if(!op.hEvent)return FALSE;
    ok=writeMode?WriteFile(pipe,bytes,length,&count,&op):ReadFile(pipe,bytes,length,&count,&op);
    if(!ok && GetLastError()==ERROR_IO_PENDING){
        if(WaitForSingleObject(op.hEvent,700)==WAIT_OBJECT_0)ok=GetOverlappedResult(pipe,&op,&count,FALSE);
        else {CancelIo(pipe);WaitForSingleObject(op.hEvent,INFINITE);}
    }
    CloseHandle(op.hEvent);
    return ok && count==length;
}
static BOOL ipcFrame(HANDLE pipe,DWORD op,const char* body,DWORD length)
{
    unsigned char bytes[8200];
    if(length>8192)return FALSE;
    memcpy(bytes,&op,4);memcpy(bytes+4,&length,4);memcpy(bytes+8,body,length);
    return ipcTransfer(pipe,bytes,length+8,TRUE);
}
static DWORD WINAPI presenceLoop(void* unused)
{
    HANDLE pipe=INVALID_HANDLE_VALUE;
    char request[1024],name[100],payload[8193];
    const char* hello="{\"v\":1,\"client_id\":\"" EPIK_DISCORD_APP "\"}";
    BOOL announced=FALSE;DWORD retry=0;
    (void)unused;
    _snprintf(request,sizeof(request)-1,"{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":%lu,\"activity\":%s},\"nonce\":\"presence\"}",(unsigned long)presenceGamePid,activity);
    while(WaitForSingleObject(presenceStop,150)==WAIT_TIMEOUT){
        DWORD available=0,header[2];
        if(pipe==INVALID_HANDLE_VALUE){
            unsigned i;DWORD now=GetTickCount();
            if(retry && now-retry<5000)continue;
            retry=now;
            for(i=0;i<10;i++){
                _snprintf(name,sizeof(name)-1,"%s%u",EPIK_DISCORD_PIPE,i);
                pipe=CreateFileA(name,GENERIC_READ|GENERIC_WRITE,0,NULL,OPEN_EXISTING,FILE_FLAG_OVERLAPPED,NULL);
                if(pipe!=INVALID_HANDLE_VALUE)break;
            }
            if(pipe==INVALID_HANDLE_VALUE)continue;
            announced=FALSE;
            if(!ipcFrame(pipe,0,hello,(DWORD)strlen(hello)))goto disconnect;
        }
        if(!PeekNamedPipe(pipe,NULL,0,NULL,&available,NULL))goto disconnect;
        if(available<8)continue;
        if(!ipcTransfer(pipe,header,8,FALSE)||header[1]>8192)goto disconnect;
        if(header[1] && !ipcTransfer(pipe,payload,header[1],FALSE))goto disconnect;
        payload[header[1]]=0;
        if(header[0]==2)goto disconnect;
        if(header[0]==3){if(!ipcFrame(pipe,4,payload,header[1]))goto disconnect;continue;}
        if(!announced && header[0]==1 && strstr(payload,"\"READY\"")){
            if(!ipcFrame(pipe,1,request,(DWORD)strlen(request)))goto disconnect;
            announced=TRUE;
        }
        continue;
disconnect:
        CloseHandle(pipe);pipe=INVALID_HANDLE_VALUE;
    }
    if(pipe!=INVALID_HANDLE_VALUE){
        _snprintf(request,sizeof(request)-1,"{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":%lu,\"activity\":null},\"nonce\":\"close\"}",(unsigned long)presenceGamePid);
        ipcFrame(pipe,1,request,(DWORD)strlen(request));CloseHandle(pipe);
    }
    return 0;
}
#ifdef __cplusplus
extern "C" {
#endif
void ep_discord_start_for_role(DWORD gamePid,BOOL studio)
{
    char disabled[2];
    if(presenceThread || GetEnvironmentVariableA("EPIKBLOX_NO_DISCORD",disabled,sizeof(disabled)))return;
    presenceGamePid=gamePid;
    activity=studio?EPIK_DISCORD_ROLE("Studio"):EPIK_DISCORD_ROLE("Player");
    presenceStop=CreateEvent(NULL,TRUE,FALSE,NULL);
    if(presenceStop)presenceThread=CreateThread(NULL,0,presenceLoop,NULL,0,NULL);
    if(!presenceThread && presenceStop){CloseHandle(presenceStop);presenceStop=NULL;}
}
void ep_discord_start_for(DWORD gamePid)
{
    ep_discord_start_for_role(gamePid,FALSE);
}
void ep_discord_start(void)
{
    ep_discord_start_for(GetCurrentProcessId());
}
void ep_discord_stop(void)
{
    if(!presenceThread)return;
    SetEvent(presenceStop);WaitForSingleObject(presenceThread,INFINITE);
    CloseHandle(presenceThread);CloseHandle(presenceStop);presenceThread=NULL;presenceStop=NULL;
}
#ifdef __cplusplus
}
#endif
