#include "StdAfx.h"
#include "ClassicMenu.h"
#include "ClassicGame.h"
#include "ClassicNetwork.h"
#include "network/Players.h"
#include "network/Player.h"
#include "util/ContentProvider.h"
#include "v8datamodel/DataModel.h"
#include <windowsx.h>
#include <algorithm>
#include <sstream>
namespace {
bool playing(RBX::DataModel* dm){RBX::Network::Players* p=dm->find<RBX::Network::Players>();return p && p->getLocalPlayer();}
void fill(RBX::Adorn* a,const CRect& r,float grey,float opacity){
    a->rect2d(G3D::Rect2D::xywh((float)r.left,(float)r.top,(float)r.Width(),(float)r.Height()),G3D::Color4(grey,grey,grey,opacity));
}
void label(RBX::Adorn* a,const std::string& s,int x,int y,float size,bool centered=false,int rgb=0xffffff){
    a->drawFont2D(s,G3D::Vector2((float)x,(float)y),size,G3D::Color4(((rgb>>16)&255)/255.f,((rgb>>8)&255)/255.f,(rgb&255)/255.f,1),G3D::Color4::clear(),
        centered?RBX::Adorn::XALIGN_CENTER:RBX::Adorn::XALIGN_LEFT,RBX::Adorn::YALIGN_CENTER,RBX::Adorn::PROPORTIONAL_SPACING);
}
std::string number(const char* title,int value){std::ostringstream s;s<<title<<" "<<value;return s.str();}
}
void ClassicMenu::layout(CRect bounds,int count){
    button=CRect(8,8,44,44);total=count;
    int width=std::min(710,std::max(148,bounds.Width()-24)),height=std::min(296,std::max(112,bounds.Height()-30));
    CPoint c=bounds.CenterPoint();panel=CRect(c.x-width/2,c.y-height/2,c.x+(width+1)/2,c.y+(height+1)/2);
    int pad=std::min(34,width/13),buttonHeight=std::min(53,height/5),gap=std::min(15,width/28);
    board=CRect(panel.left+pad*2,panel.top+height/11,panel.right-pad*2,panel.bottom-buttonHeight-pad*2);
    if(board.Height()<30)board.bottom=board.top+30;
    rowHeight=std::max(18,std::min(30,board.Height()/4));rows=std::max(1,board.Height()/rowHeight);
    scroll=std::max(0,std::min(scroll,std::max(0,count-rows)));
    rail=CRect(board.left+12,board.top+10,board.left+19,board.bottom-10);
    int thumbHeight=std::max(10,rail.Height()*std::min(rows,std::max(count,1))/std::max(1,count));
    thumbHeight=std::min(rail.Height(),thumbHeight);
    int y=rail.top+(count<=rows?0:(rail.Height()-thumbHeight)*scroll/(count-rows));
    thumb=CRect(rail.left-3,y,rail.right+3,y+thumbHeight);
    int left=panel.left+pad,available=width-2*pad-2*gap;
    for(int i=0;i<3;++i){actions[i]=CRect(left+i*available/3+i*gap,panel.bottom-height/12-buttonHeight,left+(i+1)*available/3+i*gap,panel.bottom-height/12);}
}
int ClassicMenu::hit(CPoint p) const{
    if(button.PtInRect(p))return 0;
    if(!opened)return -1;
    for(int i=0;i<3;++i)if(actions[i].PtInRect(p))return i+1;
    if(total>rows && p.x>=rail.left-5 && p.x<=rail.right+5 && p.y>=rail.top && p.y<rail.bottom)return 4;
    return -1;
}
void ClassicMenu::drawChat(RBX::Adorn* a){
    const int line=18,font=14;
    int width=std::max(110,std::min(430,(int)a->getWidth()/2-12));
    chatRows=std::max(2,std::min(8,((int)a->getHeight()-110)/38));
    chatBox=CRect(8,52,8+width,52+chatRows*line+29);
    entry=CRect(chatBox.left+3,chatBox.bottom-21,chatBox.right-3,chatBox.bottom-2);
    const std::vector<ClassicNetwork::ChatLine>& messages=ClassicNetwork::messages();
    unsigned serial=messages.empty()?0:messages.back().serial;
    if(chatVersion!=serial || chatWidth!=width){
        unsigned anchor=0;int anchoredAt=(int)history.size()-chatOffset-chatRows;
        if(chatOffset && anchoredAt>=0 && anchoredAt<(int)history.size())anchor=history[anchoredAt].serial;
        unsigned previous=chatVersion;
        if(width!=chatWidth || serial<previous){history.clear();previous=0;}
        else if(!messages.empty()){size_t n=0;while(n<history.size() && history[n].serial<messages.front().serial)++n;history.erase(history.begin(),history.begin()+n);}
        chatVersion=serial;chatWidth=width;
        for(size_t i=0;i<messages.size();++i){
            if(messages[i].serial<=previous)continue;
            const ClassicNetwork::ChatLine& m=messages[i];ChatRow row;row.serial=m.serial;row.name=m.name+": ";row.color=m.color;
            std::string rest=m.text;
            do{
                float available=width-26-a->get2DStringBounds(row.name,font,RBX::Adorn::PROPORTIONAL_SPACING).x;
                size_t cut=0,lastSpace=0;
                while(cut<rest.size()){size_t next=cut+1;while(next<rest.size() && ((unsigned char)rest[next]&0xc0)==0x80)++next;
                    if(a->get2DStringBounds(rest.substr(0,next),font,RBX::Adorn::PROPORTIONAL_SPACING).x>available)break;
                    cut=next;if(rest[cut-1]==' ')lastSpace=cut;}
                if(cut<rest.size() && lastSpace)cut=lastSpace;
                if(!cut && row.name.empty() && !rest.empty()){cut=1;while(cut<rest.size()&&((unsigned char)rest[cut]&0xc0)==0x80)++cut;}
                row.body=rest.substr(0,cut);history.push_back(row);row.name.clear();rest.erase(0,cut);
            }while(!rest.empty());
        }
        if(anchor){size_t i=0;while(i<history.size()&&history[i].serial<anchor)++i;chatOffset=(int)history.size()-(int)i-chatRows;}
    }
    chatOffset=std::max(0,std::min(chatOffset,chatMax()));int first=std::max(0,(int)history.size()-chatOffset-chatRows);
    fill(a,chatBox,.18f,.75f);
    for(int i=0;i<chatRows && first+i<(int)history.size();++i){
        const ChatRow& row=history[first+i];int x=chatBox.left+7,y=chatBox.top+12+line*i;
        if(!row.name.empty()){label(a,row.name,x,y,font,false,row.color);x+=(int)a->get2DStringBounds(row.name,font,RBX::Adorn::PROPORTIONAL_SPACING).x;}
        label(a,row.body,x,y,font);
    }
    chatTrack=CRect(chatBox.right-9,chatBox.top+5,chatBox.right-3,entry.top-3);
    chatThumb.SetRectEmpty();
    if(chatMax()){fill(a,chatTrack,.34f,.85f);int ht=std::max(12,chatTrack.Height()*chatRows/(int)history.size());
        int top=chatTrack.top+(chatTrack.Height()-ht)*(chatMax()-chatOffset)/chatMax();
        chatThumb=CRect(chatTrack.left,top,chatTrack.right,top+ht);fill(a,chatThumb,.68f,.95f);}
    fill(a,entry,.13f,.75f);
    std::string prompt=typing?text+"|":"Click or press / to chat";
    while(!prompt.empty() && a->get2DStringBounds(prompt,font,RBX::Adorn::PROPORTIONAL_SPACING).x>entry.Width()-10)prompt.erase(0,1);
    label(a,prompt,entry.left+5,entry.CenterPoint().y,font,false,typing?0xffffff:0xc9c9c9);
}
void ClassicMenu::draw(RBX::Adorn* a,RBX::DataModel* dm){
    if(!playing(dm)){close();button.SetRectEmpty();return;}
    std::vector<ClassicGame::Score> list;if(opened)ClassicGame::scores(dm,list);
    layout(CRect(0,0,a->getWidth(),a->getHeight()),(int)list.size());
    if(icon.isNull())icon=a->createTextureProxy(RBX::ContentProvider::singleton().getAssetFile("textures/EpikbloxMenu.png"));
    a->setTexture(0,icon);a->rect2d(G3D::Rect2D::xywh(8,8,36,36),G3D::Color4(1,1,1,1));a->setTexture(0,NULL);
    if(ClassicNetwork::active())drawChat(a);else{chatBox.SetRectEmpty();entry.SetRectEmpty();chatThumb.SetRectEmpty();}
    if(!opened)return;
    fill(a,panel,.37f,.75f);fill(a,board,.25f,.79f);
    if(total>rows){fill(a,rail,.53f,.85f);fill(a,thumb,.70f,1);}
    int start=board.left+std::min(52,board.Width()/8);
    for(int row=0;row<rows && scroll+row<total;++row){
        const ClassicGame::Score& p=list[scroll+row];int y=board.top+row*rowHeight+rowHeight/2;
        float font=(float)std::max(10,std::min(17,board.Width()/28));
        std::string n=p.name;int maxName=std::max(5,(board.Width()/2-25)/(int)(font*.62f));
        if((int)n.size()>maxName)n=n.substr(0,maxName-2)+"..";
        label(a,n,start,y,font,false,p.color);label(a,number("KO's",p.knockouts),board.left+board.Width()*60/100,y,font);
        label(a,number("Wipeouts",p.wipeouts),board.left+board.Width()*77/100,y,font);
        fill(a,CRect(start,y+rowHeight/2-2,board.right-5,y+rowHeight/2),.57f,.78f);
    }
    const char* names[]={"Reset","Leave","Resume"};
    for(int i=0;i<3;++i){fill(a,actions[i],pressed==i+1?.26f:hot==i+1?.47f:.34f,.92f);
        label(a,names[i],actions[i].CenterPoint().x,actions[i].CenterPoint().y,(float)std::min(30,std::max(13,actions[i].Width()/5)),true);}
}
bool ClassicMenu::input(CWnd* wnd,RBX::DataModel* dm,UINT msg,WPARAM wp,LPARAM lp){
    if(!playing(dm)){close();return false;}
    CPoint point(GET_X_LPARAM(lp),GET_Y_LPARAM(lp));
    if(msg==WM_MOUSEWHEEL)wnd->ScreenToClient(&point);
    if(!opened && ClassicNetwork::active()){
        if(msg==WM_MOUSEWHEEL && chatMax()>0 && chatBox.PtInRect(point)){chatOffset=std::max(0,std::min(chatMax(),chatOffset+3*GET_WHEEL_DELTA_WPARAM(wp)/WHEEL_DELTA));return true;}
        if(msg==WM_LBUTTONDOWN && chatMax() && chatTrack.PtInRect(point)){chatDrag=chatThumb.PtInRect(point)?point.y-chatThumb.top:chatThumb.Height()/2;wnd->SetCapture();}
        if(chatDrag>=0 && (msg==WM_MOUSEMOVE||msg==WM_LBUTTONDOWN)){int span=chatTrack.Height()-chatThumb.Height();
            if(span>0)chatOffset=std::max(0,std::min(chatMax(),chatMax()-MulDiv(point.y-chatDrag-chatTrack.top,chatMax(),span)));return true;}
        if(chatDrag>=0 && msg==WM_LBUTTONUP){chatDrag=-1;if(::GetCapture()==wnd->GetSafeHwnd())::ReleaseCapture();return true;}
        if(msg==WM_LBUTTONDOWN && entry.PtInRect(point)){typing=true;return true;}
    }
    if(!opened && ClassicNetwork::active() && (typing || (msg==WM_CHAR && wp=='/'))){
        if(!typing){typing=true;text.clear();return true;}
        if(msg==WM_KEYDOWN && wp==VK_ESCAPE){typing=false;text.clear();return true;}
        if(msg==WM_CHAR){if(wp==13){ClassicGame::chat(text,false);typing=false;text.clear();}
            else if(wp==8){if(!text.empty())text.erase(text.size()-1);}else if(wp>=32 && wp<256 && text.size()<160)text+=(char)wp;}
        return true;
    }
    if(msg==WM_KEYDOWN && wp==VK_ESCAPE && !(lp&(1L<<30))){opened=!opened;pressed=hot=-1;sliding=false;wnd->Invalidate(FALSE);return true;}
    if(msg==WM_MOUSEMOVE){hot=hit(point);if(sliding && rail.Height()>thumb.Height())
        scroll=std::max(0,std::min(total-rows,MulDiv(point.y-dragOffset-rail.top,total-rows,rail.Height()-thumb.Height())));
        return opened;}
    if(msg==WM_LBUTTONDOWN || msg==WM_LBUTTONDBLCLK){int chosen=hit(point);if(chosen<0)return opened;
        pressed=chosen;if(chosen==4){sliding=true;dragOffset=thumb.PtInRect(point)?point.y-thumb.top:thumb.Height()/2;
        if(rail.Height()>thumb.Height())scroll=std::max(0,std::min(total-rows,MulDiv(point.y-dragOffset-rail.top,total-rows,rail.Height()-thumb.Height())));}
        wnd->SetCapture();return true;}
    if(msg==WM_LBUTTONUP && (pressed>=0 || opened)){int action=pressed;pressed=-1;sliding=false;
        if(::GetCapture()==wnd->GetSafeHwnd())::ReleaseCapture();
        if(action>=0 && action==hit(point)){
            if(action==0)opened=!opened;
            if(action==1){close();ClassicGame::reset(dm);}
            if(action==2){close();ClassicGame::leave(dm);}
            if(action==3)close();
        }
        wnd->Invalidate(FALSE);return true;}
    if(opened && msg==WM_MOUSEWHEEL){scroll=std::max(0,std::min(std::max(0,total-rows),scroll-(short)HIWORD(wp)/WHEEL_DELTA));return true;}
    return opened && msg!=WM_SETCURSOR;
}
