#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#include <windows.h>
#include <wincrypt.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <shlobj.h>
#include <propkey.h>
#include <propsys.h>
#include <commdlg.h>
#include <stdio.h>
#include <wchar.h>
#include "platform.h"
#include "ep_diagnostics.h"
static int inhibit;static HWND hwnd;static WNDPROC previous;static int mode;static POINT anchor;static float raw_x,raw_y;static int absolute_valid;static LONG absolute_x,absolute_y;
typedef HGLRC (WINAPI *EpGetContext)(void);
typedef HDC (WINAPI *EpGetDC)(void);
static EpGetContext get_context;
static EpGetDC get_dc;
static HGLRC renderer_context;
static HDC renderer_dc;

void ep_win_store_render_context(void) {
    HMODULE gl=GetModuleHandleW(L"opengl32.dll");
    // The bundled Mesa frontend destroys its D3D12 device during a dynamic
    // DLL detach. Joining the D3D12 worker there holds the Windows loader
    // lock. Keep this backend resident until process exit; GLFW still destroys
    // the window and rendering context normally.
    HMODULE gallium=GetModuleHandleW(L"libgallium_wgl.dll");
    if(gl && gallium) {
        HMODULE pinned;
        GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
                           (LPCWSTR)gallium, &pinned);
        GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
                           (LPCWSTR)gl, &pinned);
    }
    get_context=gl?(EpGetContext)GetProcAddress(gl,"wglGetCurrentContext"):NULL;
    get_dc=gl?(EpGetDC)GetProcAddress(gl,"wglGetCurrentDC"):NULL;
    renderer_context=get_context?get_context():NULL;
    renderer_dc=get_dc?get_dc():NULL;
}
int ep_win_render_context_matches(void) {
    if (!renderer_context || !renderer_dc) return 1; // Non-WGL backend.
    return get_context()==renderer_context && get_dc()==renderer_dc;
}
static void unlock_mouse(void){if(mode)ClipCursor(NULL);mode=0;raw_x=raw_y=0;absolute_valid=0;}
static void clip_anchor(void){POINT p=anchor;if(mode==2){RECT client;GetClientRect(hwnd,&client);p.x=(client.left+client.right)/2;p.y=(client.top+client.bottom)/2;ClientToScreen(hwnd,&p);anchor=p;}RECT bounds={p.x,p.y,p.x+1,p.y+1};ClipCursor(&bounds);}
static LRESULT CALLBACK ep_window(HWND window,UINT msg,WPARAM w,LPARAM l){
 switch(msg) {
 case WM_SIZE:
   ep_diag_window(w==SIZE_MINIMIZED,GetFocus()==window,(int)LOWORD(l),(int)HIWORD(l));
   break;
 case WM_POWERBROADCAST: ep_diag_event("window_power",0,(int64_t)w); break;
 case WM_DISPLAYCHANGE: ep_diag_event("window_display",w,(int64_t)(uint32_t)l); break;
 case WM_DPICHANGED: ep_diag_event("window_dpi",0,LOWORD(w)); break;
 case WM_ACTIVATEAPP: ep_diag_event("window_activation",0,w!=0); break;
 case WM_SHOWWINDOW: ep_diag_event("window_visible",0,w!=0); break;
 case WM_ENTERSIZEMOVE: ep_diag_event("window_size_move",0,1); break;
 case WM_EXITSIZEMOVE: ep_diag_event("window_size_move",0,0); break;
 }

 if(msg==WM_KILLFOCUS||(msg==WM_ACTIVATEAPP&&!w)||(msg==WM_SIZE&&w==SIZE_MINIMIZED)||msg==WM_DESTROY){inhibit=1;unlock_mouse();}
 if((msg==WM_MOVE||msg==WM_SIZE)&&mode){inhibit=1;unlock_mouse();}
 if(msg==WM_RBUTTONUP&&mode==1)unlock_mouse();
 if(msg==WM_INPUT&&mode&&GetForegroundWindow()==window){RAWINPUT raw;UINT size=sizeof(raw);if(GetRawInputData((HRAWINPUT)l,RID_INPUT,&raw,&size,sizeof(RAWINPUTHEADER))!=UINT_MAX&&raw.header.dwType==RIM_TYPEMOUSE){RAWMOUSE *m=&raw.data.mouse;if(m->usFlags&MOUSE_MOVE_ABSOLUTE){if(absolute_valid){int width=GetSystemMetrics((m->usFlags&MOUSE_VIRTUAL_DESKTOP)?SM_CXVIRTUALSCREEN:SM_CXSCREEN);int height=GetSystemMetrics((m->usFlags&MOUSE_VIRTUAL_DESKTOP)?SM_CYVIRTUALSCREEN:SM_CYSCREEN);raw_x+=(m->lLastX-absolute_x)*(float)width/65535;raw_y+=(m->lLastY-absolute_y)*(float)height/65535;}absolute_x=m->lLastX;absolute_y=m->lLastY;absolute_valid=1;}else{raw_x+=m->lLastX;raw_y+=m->lLastY;absolute_valid=0;}}}
 return CallWindowProcW(previous,window,msg,w,l);
}
static int studio_mode;
static HRESULT shell_string(IPropertyStore *store,REFPROPERTYKEY key,WCHAR *text){
 PROPVARIANT value={0};value.vt=VT_LPWSTR;value.pwszVal=text;
 return IPropertyStore_SetValue(store,key,&value);
}
static void set_pin_target(HWND window,const WCHAR *launcher){
 if(GetFileAttributesW(launcher)==INVALID_FILE_ATTRIBUTES)return;
 WCHAR command[32768],name[32768],icon[32768];
 if(wcslen(launcher)>32000)return;
 swprintf(command,32768,L"\"%ls\"",launcher);swprintf(name,32768,L"@%ls,-201",launcher);swprintf(icon,32768,L"%ls,0",launcher);
 HRESULT init=CoInitializeEx(NULL,COINIT_APARTMENTTHREADED);
 IPropertyStore *store=NULL;
 if(SUCCEEDED(SHGetPropertyStoreForWindow(window,&IID_IPropertyStore,(void**)&store))){
  HRESULT hr=shell_string(store,&PKEY_AppUserModel_RelaunchCommand,command);
  if(SUCCEEDED(hr))hr=shell_string(store,&PKEY_AppUserModel_RelaunchDisplayNameResource,name);
  if(SUCCEEDED(hr))hr=shell_string(store,&PKEY_AppUserModel_RelaunchIconResource,icon);
  if(SUCCEEDED(hr))hr=shell_string(store,&PKEY_AppUserModel_ID,studio_mode?L"EpikBlox.Studio":L"EpikBlox.Client");
  if(SUCCEEDED(hr))hr=IPropertyStore_Commit(store);
  if(FAILED(hr))ep_diag_event("taskbar_relaunch_error",0,hr);
  IPropertyStore_Release(store);
 }
 if(SUCCEEDED(init))CoUninitialize();
}
void ep_win_prepare(int studio){studio_mode=studio;SetCurrentProcessExplicitAppUserModelID(studio ? L"EpikBlox.Studio" : L"EpikBlox.Client");}
void ep_win_init(void *window){hwnd=(HWND)window;CURSORINFO visible={sizeof(visible)};if(GetCursorInfo(&visible)&&!(visible.flags&CURSOR_SHOWING)){typedef int (WINAPI *ShowSystemCursor)(BOOL);ShowSystemCursor show=(ShowSystemCursor)GetProcAddress(GetModuleHandleW(L"user32.dll"),"ShowCursor");if(show){for(int i=0;i<16&&show(TRUE)<0;i++){}}}SetCursor(LoadCursorW(NULL,IDC_ARROW));RAWINPUTDEVICE device={1,2,0,hwnd};RegisterRawInputDevices(&device,1,sizeof(device));previous=(WNDPROC)SetWindowLongPtrW(hwnd,GWLP_WNDPROC,(LONG_PTR)ep_window);}
void ep_win_mouse(int desired){if(!desired||GetForegroundWindow()!=hwnd){if(mode)unlock_mouse();return;}if(mode==desired||inhibit)return;raw_x=raw_y=0;absolute_valid=0;GetCursorPos(&anchor);mode=desired;clip_anchor();}
void ep_win_poll(float *x,float *y,int focused,int right){if(!right)inhibit=0;if(!focused){inhibit=1;unlock_mouse();}else if(mode==1&&!right)unlock_mouse();if(mode==2)clip_anchor();*x=raw_x;*y=raw_y;raw_x=raw_y=0;}
void ep_win_close(void){unlock_mouse();if(hwnd&&previous)SetWindowLongPtrW(hwnd,GWLP_WNDPROC,(LONG_PTR)previous);RAWINPUTDEVICE device={1,2,RIDEV_REMOVE,NULL};RegisterRawInputDevices(&device,1,sizeof(device));hwnd=NULL;previous=NULL;}
int ep_cursor_test(void){
 RECT before,locked,after,client;GetClipCursor(&before);SetForegroundWindow(hwnd);GetClientRect(hwnd,&client);POINT center={(client.right-client.left)/2,(client.bottom-client.top)/2};ClientToScreen(hwnd,&center);SetCursorPos(center.x,center.y);
 for(int i=0;i<100;i++){CURSORINFO info={sizeof(info)};float x,y;ep_win_poll(&x,&y,1,0);ep_win_mouse(1);GetCursorInfo(&info);GetClipCursor(&locked);if(mode!=1)return -1;if(!(info.flags&CURSOR_SHOWING))return -200-(int)info.flags;if(locked.right-locked.left!=1)return -3;if(locked.bottom-locked.top!=1)return -4;
 raw_x=12;raw_y=-4;ep_win_poll(&x,&y,1,1);if(x!=12||y!=-4)return -5;ep_win_poll(&x,&y,1,1);if(x!=0||y!=0)return -6;
 ep_win_poll(&x,&y,0,1);GetClipCursor(&after);if(mode||x||y)return -7;if(!EqualRect(&before,&after))return -8;ep_win_mouse(1);if(mode)return -9;
 ep_win_poll(&x,&y,1,0);ep_win_mouse(1);GetCursorInfo(&info);if(!(info.flags&CURSOR_SHOWING))return -10;ep_win_poll(&x,&y,1,0);GetClipCursor(&after);if(mode)return -11;if(!EqualRect(&before,&after))return -12;
 }RECT foreign=before;foreign.right=foreign.left+100;foreign.bottom=foreign.top+100;if(!ClipCursor(&foreign))return -13;float x,y;ep_win_poll(&x,&y,0,0);GetClipCursor(&after);int preserved=EqualRect(&foreign,&after);ClipCursor(NULL);if(!preserved)return -14;return 1;
}
int ep_secret_save(const char *path,const unsigned char *data,int size){
 if(size<1||size>4096)return 0;
 wchar_t file[4096],temporary[4104];
 if(!MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,path,-1,file,4096))return 0;
 swprintf(temporary,4104,L"%ls.tmp",file);
 DATA_BLOB in={(DWORD)size,(BYTE*)data},out={0};
 if(!CryptProtectData(&in,L"EpikBlox session",NULL,NULL,NULL,CRYPTPROTECT_UI_FORBIDDEN,&out))return 0;
 FILE *f=_wfopen(temporary,L"wb");int ok=0;
 if(f){ok=fwrite(out.pbData,1,out.cbData,f)==out.cbData;if(fclose(f))ok=0;}
 SecureZeroMemory(out.pbData,out.cbData);LocalFree(out.pbData);
 if(ok)ok=MoveFileExW(temporary,file,MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)!=0;
 if(!ok)DeleteFileW(temporary);
 return ok;
}
int ep_secret_load(const char *path,unsigned char *data,int capacity){wchar_t file[4096];if(!MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,path,-1,file,4096))return 0;FILE *f=_wfopen(file,L"rb");if(!f)return 0;BYTE buffer[8192];size_t n=fread(buffer,1,sizeof(buffer),f);int extra=fgetc(f);fclose(f);if(!n||extra!=EOF)return 0;DATA_BLOB in={(DWORD)n,buffer},out={0};if(!CryptUnprotectData(&in,NULL,NULL,NULL,NULL,CRYPTPROTECT_UI_FORBIDDEN,&out))return 0;int result=0;if(out.cbData<(DWORD)capacity){memcpy(data,out.pbData,out.cbData);data[out.cbData]=0;result=(int)out.cbData;}SecureZeroMemory(out.pbData,out.cbData);LocalFree(out.pbData);SecureZeroMemory(buffer,sizeof(buffer));return result;}
int ep_cursor_test_window(void){
 HINSTANCE instance=GetModuleHandleW(NULL);WNDCLASSW klass={0};klass.lpfnWndProc=DefWindowProcW;klass.hInstance=instance;klass.hCursor=LoadCursorW(NULL,IDC_ARROW);klass.lpszClassName=L"EpikBloxCursorCheck";RegisterClassW(&klass);
 HWND window=CreateWindowExW(0,klass.lpszClassName,L"EpikBlox cursor check",WS_OVERLAPPEDWINDOW|WS_VISIBLE,40,40,500,350,NULL,NULL,instance,NULL);if(!window)return -100;
 ep_win_init(window);SetForegroundWindow(window);SetFocus(window);SetCursor(LoadCursorW(NULL,IDC_ARROW));for(int i=0;i<20;i++){MSG msg;while(PeekMessageW(&msg,NULL,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}Sleep(10);}
 INPUT mouse[2]={0};mouse[0].type=INPUT_MOUSE;mouse[0].mi.dx=1;mouse[0].mi.dwFlags=MOUSEEVENTF_MOVE;mouse[1].type=INPUT_MOUSE;mouse[1].mi.dx=-1;mouse[1].mi.dwFlags=MOUSEEVENTF_MOVE;SendInput(2,mouse,sizeof(INPUT));for(int i=0;i<20;i++){MSG msg;while(PeekMessageW(&msg,NULL,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}Sleep(10);}
 int result=ep_cursor_test();ep_win_close();DestroyWindow(window);UnregisterClassW(klass.lpszClassName,instance);return result;
}
void ep_failure(const char *message){WCHAR wide[4096];if(MultiByteToWideChar(CP_UTF8,0,message,-1,wide,4096)>0)MessageBoxW(NULL,wide,L"EpikBlox",MB_OK|MB_ICONERROR);}
int ep_pick_file(char *output,int capacity){
 WCHAR file[32768]={0};OPENFILENAMEW dialog={0};dialog.lStructSize=sizeof(dialog);dialog.hwndOwner=hwnd;dialog.lpstrFile=file;dialog.nMaxFile=32768;
 dialog.lpstrFilter=L"Supported files\0*.png;*.webp;*.glb;*.mp3\0All files\0*.*\0\0";dialog.Flags=OFN_EXPLORER|OFN_FILEMUSTEXIST|OFN_PATHMUSTEXIST|OFN_NOCHANGEDIR;
 return GetOpenFileNameW(&dialog)&&WideCharToMultiByte(CP_UTF8,0,file,-1,output,capacity,NULL,NULL)>0;
}


// Make the editor discoverable without adding a fourth item to the player's ZIP.
static void register_studio_shortcut(const WCHAR *root) {
    WCHAR launcher[32768];
    if (swprintf_s(launcher,32768,L"%ls\\UserData\\EpikBloxStudio.exe",root)<0 ||
        GetFileAttributesW(launcher)==INVALID_FILE_ATTRIBUTES) return;
    PWSTR programs=NULL;
    if (FAILED(SHGetKnownFolderPath(&FOLDERID_Programs,0,NULL,&programs))) return;
    WCHAR linkPath[32768];
    int valid=swprintf_s(linkPath,32768,L"%ls\\EpikBlox Studio.lnk",programs);
    CoTaskMemFree(programs);
    if(valid<0) return;
    HRESULT init=CoInitializeEx(NULL,COINIT_APARTMENTTHREADED);
    if(FAILED(init) && init!=RPC_E_CHANGED_MODE) return;
    IShellLinkW *link=NULL;
    if(SUCCEEDED(CoCreateInstance(&CLSID_ShellLink,NULL,CLSCTX_INPROC_SERVER,&IID_IShellLinkW,(void**)&link))) {
        IPersistFile *file=NULL;
        if(SUCCEEDED(IShellLinkW_QueryInterface(link,&IID_IPersistFile,(void**)&file))) {
            // A moved bundle needs a refreshed target. An existing correct pin needs no write.
            WCHAR old[32768]={0};
            if(FAILED(IPersistFile_Load(file,linkPath,STGM_READ)) ||
               FAILED(IShellLinkW_GetPath(link,old,32768,NULL,SLGP_RAWPATH)) || _wcsicmp(old,launcher)) {
                IShellLinkW_SetPath(link,launcher);
                IShellLinkW_SetWorkingDirectory(link,root);
                IShellLinkW_SetDescription(link,L"EpikBlox Studio");
                IPersistFile_Save(file,linkPath,TRUE);
            }
            IPersistFile_Release(file);
        }
        IShellLinkW_Release(link);
    }
    if(SUCCEEDED(init)) CoUninitialize();
}

/* Keep taskbar pins stable while the runtime lives inside UserData. */
void ep_register_bundle(void){
 WCHAR exe[32768],root[32768],runtime[32768],marker[32768],uninstall[32768],data[32768],source[32768],stable[32768],command[32768];
 if(!GetModuleFileNameW(NULL,exe,32768))return;wcscpy_s(root,32768,exe);WCHAR *last=wcsrchr(root,L'\\');if(!last)return;*last=0;
 swprintf(marker,32768,L"%ls\\EpikBlox.ini",root);if(GetPrivateProfileIntW(L"EpikBlox",L"bundle",0,marker)!=1)return;
 wcscpy_s(runtime,32768,root);
 last=wcsrchr(root,L'\\');if(!last||_wcsicmp(last+1,L"Runtime"))return;*last=0;last=wcsrchr(root,L'\\');if(!last||_wcsicmp(last+1,L"UserData"))return;*last=0;
 swprintf(exe,32768,L"%ls\\EpikBlox.exe",root);
 swprintf(uninstall,32768,L"%ls\\Uninstall.exe",root);if(GetFileAttributesW(uninstall)==INVALID_FILE_ATTRIBUTES)return;
 register_studio_shortcut(root);
 DWORD n=GetEnvironmentVariableW(L"LOCALAPPDATA",data,32768);if(!n||n>32000)return;wcscat_s(data,32768,L"\\EpikBloxClient");CreateDirectoryW(data,NULL);
 swprintf(source,32768,L"%ls\\assets\\launcher\\EpikBloxClient.exe",runtime);swprintf(stable,32768,L"%ls\\EpikBloxClient.exe",data);if(_wcsicmp(source,stable))CopyFileW(source,stable,FALSE);
 if(!studio_mode)set_pin_target(hwnd,stable);else{swprintf(command,32768,L"%ls\\UserData\\EpikBloxStudio.exe",root);set_pin_target(hwnd,command);}
 HKEY key;DWORD kind;const REGSAM access=KEY_SET_VALUE|KEY_WOW64_64KEY;
 if(RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\EpikBlox",0,NULL,0,access,NULL,&key,&kind)==ERROR_SUCCESS){RegSetValueExW(key,L"ClientPath",0,REG_SZ,(BYTE*)exe,(DWORD)((wcslen(exe)+1)*2));RegSetValueExW(key,L"BundleDirectory",0,REG_SZ,(BYTE*)root,(DWORD)((wcslen(root)+1)*2));RegCloseKey(key);}
 if(RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\Classes\\epikblox",0,NULL,0,access,NULL,&key,&kind)==ERROR_SUCCESS){const WCHAR name[]=L"URL:EpikBlox Protocol";RegSetValueExW(key,NULL,0,REG_SZ,(BYTE*)name,sizeof(name));RegSetValueExW(key,L"URL Protocol",0,REG_SZ,(BYTE*)L"",2);RegCloseKey(key);}
 if(RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\Classes\\epikblox\\shell\\open\\command",0,NULL,0,access,NULL,&key,&kind)==ERROR_SUCCESS){swprintf(command,32768,L"\"%ls\" \"%%1\"",stable);RegSetValueExW(key,NULL,0,REG_SZ,(BYTE*)command,(DWORD)((wcslen(command)+1)*2));RegCloseKey(key);}
 RegDeleteKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EpikBloxClient",KEY_WOW64_32KEY,0);
 if(RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EpikBloxClient",0,NULL,0,access,NULL,&key,&kind)==ERROR_SUCCESS){
  const WCHAR name[]=L"EpikBlox",version[]=L"0.4.9";DWORD one=1;
  RegSetValueExW(key,L"DisplayName",0,REG_SZ,(BYTE*)name,sizeof(name));RegSetValueExW(key,L"DisplayVersion",0,REG_SZ,(BYTE*)version,sizeof(version));RegSetValueExW(key,L"InstallLocation",0,REG_SZ,(BYTE*)root,(DWORD)((wcslen(root)+1)*2));
  swprintf(command,32768,L"\"%ls\"",uninstall);RegSetValueExW(key,L"UninstallString",0,REG_SZ,(BYTE*)command,(DWORD)((wcslen(command)+1)*2));RegSetValueExW(key,L"DisplayIcon",0,REG_SZ,(BYTE*)exe,(DWORD)((wcslen(exe)+1)*2));RegSetValueExW(key,L"NoModify",0,REG_DWORD,(BYTE*)&one,4);RegSetValueExW(key,L"NoRepair",0,REG_DWORD,(BYTE*)&one,4);RegCloseKey(key);
 }
}
