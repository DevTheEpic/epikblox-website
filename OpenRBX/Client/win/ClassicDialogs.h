#pragma once
#include <windows.h>
#include <commctrl.h>
#include <string>
#include <vector>

namespace ClassicDialogs {
struct Modal {
    HWND owner,cover,form;
    int result;
    Modal(HWND parent):owner(parent),cover(NULL),form(NULL),result(0){}
};
inline void finish(HWND form,int result) {
    Modal* state=(Modal*)GetPropW(GetParent(form),L"Epikblox.Modal");
    if(state){state->result=result;PostMessageW(state->cover,WM_NULL,0,0);}
}
inline void layout(Modal& m) {
    if(!m.cover || !m.form)return;
    RECT area,box;GetClientRect(m.owner,&area);GetWindowRect(m.form,&box);
    SetWindowPos(m.cover,HWND_TOP,0,0,area.right,area.bottom,SWP_NOACTIVATE);
    int w=box.right-box.left,h=box.bottom-box.top;
    SetWindowPos(m.form,HWND_TOP,(area.right>w?(area.right-w)/2:0),(area.bottom>h?(area.bottom-h)/2:0),0,0,SWP_NOSIZE|SWP_NOACTIVATE);
}
inline LRESULT CALLBACK ownerProc(HWND w,UINT msg,WPARAM wp,LPARAM lp,UINT_PTR id,DWORD_PTR data) {
    Modal& m=*(Modal*)data;
    if(msg==WM_SIZE){LRESULT r=DefSubclassProc(w,msg,wp,lp);layout(m);return r;}
    if(msg==WM_CLOSE){if(m.form)SendMessageW(m.form,WM_COMMAND,IDCANCEL,0);return 0;}
    if(msg==WM_SETFOCUS && m.form){SetFocus(m.form);return 0;}
    if(msg==WM_COMMAND || msg==WM_INITMENUPOPUP)return 0;
    if(msg==WM_NCDESTROY){m.result=IDCANCEL;RemoveWindowSubclass(w,ownerProc,id);}
    return DefSubclassProc(w,msg,wp,lp);
}
inline int run(HWND owner,WORD resource,DLGPROC proc,LPARAM data) {
    if(!IsWindow(owner))return -1;
    Modal m(owner);HWND previous=GetFocus();
    m.cover=CreateWindowExW(WS_EX_CONTROLPARENT,L"STATIC",NULL,WS_CHILD|WS_VISIBLE|WS_CLIPSIBLINGS|WS_CLIPCHILDREN|SS_ETCHEDFRAME,0,0,1,1,owner,NULL,GetModuleHandleW(NULL),NULL);
    if(!m.cover)return -1;
    SetPropW(m.cover,L"Epikblox.Modal",(HANDLE)&m);
    m.form=CreateDialogParamW(GetModuleHandleW(NULL),MAKEINTRESOURCEW(resource),m.cover,proc,data);
    if(!m.form){DestroyWindow(m.cover);return -1;}
    layout(m);ShowWindow(m.form,SW_SHOW);UpdateWindow(m.cover);
    if(!IsChild(m.form,GetFocus()))SetFocus(GetNextDlgTabItem(m.form,NULL,FALSE));
    UINT_PTR id=(UINT_PTR)&m;
    if(!SetWindowSubclass(owner,ownerProc,id,(DWORD_PTR)&m)){DestroyWindow(m.cover);return -1;}
    MSG msg;int quit=-1;
    while(!m.result && IsWindow(m.form)){
        BOOL got=GetMessageW(&msg,NULL,0,0);
        if(got<=0){if(got==0)quit=(int)msg.wParam;break;}
        if(msg.hwnd!=m.form && !IsChild(m.form,msg.hwnd) && (msg.hwnd==owner||IsChild(owner,msg.hwnd)) &&
          ((msg.message>=WM_KEYFIRST&&msg.message<=WM_KEYLAST)||(msg.message>=WM_MOUSEFIRST&&msg.message<=WM_MOUSELAST)))continue;
        if(IsDialogMessageW(m.form,&msg))continue;
        TranslateMessage(&msg);DispatchMessageW(&msg);
    }
    if(IsWindow(owner))RemoveWindowSubclass(owner,ownerProc,id);
    if(IsWindow(m.cover)){RemovePropW(m.cover,L"Epikblox.Modal");DestroyWindow(m.cover);}
    if(IsWindow(previous) && IsWindowEnabled(previous))SetFocus(previous);
    if(quit>=0)PostQuitMessage(quit);
    return m.result?m.result:IDCANCEL;
}
struct Question {
    const wchar_t* title;
    const wchar_t* label;
    UINT flags;
    std::wstring* value;
    const std::vector<std::wstring>* choices;
    int selected,cancel,ids[3];
    Question(const wchar_t* t,const wchar_t* l,UINT f):title(t),label(l),flags(f),value(NULL),choices(NULL),selected(-1),cancel(IDCANCEL){}
};
inline INT_PTR CALLBACK questionProc(HWND window,UINT msg,WPARAM w,LPARAM l){
    Question* q=(Question*)GetWindowLongPtrW(window,GWLP_USERDATA);
    if(msg==WM_INITDIALOG){
        q=(Question*)l;SetWindowLongPtrW(window,GWLP_USERDATA,(LONG_PTR)q);
        SetDlgItemTextW(window,4891,q->title);SetDlgItemTextW(window,4892,q->label);
        HWND field=GetDlgItem(window,4893),list=GetDlgItem(window,4897);
        if(q->value){SendMessageW(field,EM_SETLIMITTEXT,1024,0);SetWindowTextW(field,q->value->c_str());ShowWindow(field,SW_SHOW);}
        if(q->choices){for(size_t i=0;i<q->choices->size();++i)SendMessageW(list,CB_ADDSTRING,0,(LPARAM)(*q->choices)[i].c_str());SendMessageW(list,CB_SETCURSEL,0,0);ShowWindow(list,SW_SHOW);}
        const wchar_t* labels[3]={L"OK",NULL,NULL};q->ids[0]=IDOK;q->ids[1]=IDCANCEL;q->ids[2]=IDCANCEL;
        UINT mode=q->flags&MB_TYPEMASK;
        if(mode==MB_YESNO || mode==MB_YESNOCANCEL){labels[0]=L"Yes";labels[1]=L"No";q->ids[0]=IDYES;q->ids[1]=IDNO;
            if(mode==MB_YESNOCANCEL)labels[2]=L"Cancel";else q->cancel=IDNO;}
        else if(mode==MB_RETRYCANCEL){labels[0]=L"Retry";q->ids[0]=IDRETRY;labels[1]=L"Cancel";}
        else if(mode==MB_ABORTRETRYIGNORE){labels[0]=L"Abort";labels[1]=L"Retry";labels[2]=L"Ignore";q->ids[0]=IDABORT;q->ids[1]=IDRETRY;q->ids[2]=IDIGNORE;q->cancel=IDABORT;}
        else if(mode==MB_OKCANCEL)labels[1]=L"Cancel";else q->cancel=IDOK;
        int defaultButton=(q->flags&MB_DEFMASK)>>8;if(defaultButton>2||!labels[defaultButton])defaultButton=0;
        for(int i=0;i<3;++i){HWND button=GetDlgItem(window,4894+i);
            if(labels[i]){SetWindowTextW(button,labels[i]);ShowWindow(button,SW_SHOW);SendMessageW(button,BM_SETSTYLE,i==defaultButton?BS_DEFPUSHBUTTON:BS_PUSHBUTTON,TRUE);}}
        SendMessageW(window,DM_SETDEFID,4894+defaultButton,0);
        SetFocus(q->value?field:q->choices?list:GetDlgItem(window,4894+defaultButton));return FALSE;
    }
    if(!q)return FALSE;
    if(msg==WM_CLOSE || (msg==WM_COMMAND && LOWORD(w)==IDCANCEL)){finish(window,q->cancel);return TRUE;}
    if(msg==WM_COMMAND && (LOWORD(w)==IDOK || (LOWORD(w)>=4894 && LOWORD(w)<=4896))){
        int id=LOWORD(w)==IDOK?q->ids[0]:q->ids[LOWORD(w)-4894];
        if(id==IDOK && q->value){wchar_t value[1025];GetDlgItemTextW(window,4893,value,1025);*q->value=value;}
        if(id==IDOK && q->choices)q->selected=(int)SendDlgItemMessageW(window,4897,CB_GETCURSEL,0,0);
        finish(window,id);return TRUE;
    }
    return FALSE;
}
inline int message(HWND owner,const wchar_t* title,const wchar_t* label,UINT flags){Question q(title,label,flags);return run(owner,4890,questionProc,(LPARAM)&q);}
inline bool prompt(HWND owner,const wchar_t* title,const wchar_t* label,std::wstring& value){Question q(title,label,MB_OKCANCEL);q.value=&value;return run(owner,4890,questionProc,(LPARAM)&q)==IDOK;}
inline int choose(HWND owner,const wchar_t* title,const wchar_t* label,const std::vector<std::wstring>& values){Question q(title,label,MB_OKCANCEL);q.choices=&values;return run(owner,4890,questionProc,(LPARAM)&q)==IDOK?q.selected:-1;}
}
