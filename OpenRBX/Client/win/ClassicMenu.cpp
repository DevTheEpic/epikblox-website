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
void label(RBX::Adorn* a,const std::string& s,int x,int y,float size,bool centered=false){
    a->drawFont2D(s,G3D::Vector2((float)x,(float)y),size,G3D::Color4(1,1,1,1),G3D::Color4::clear(),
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
void ClassicMenu::draw(RBX::Adorn* a,RBX::DataModel* dm){
    if(!playing(dm)){close();button.SetRectEmpty();return;}
    std::vector<ClassicGame::Score> list;if(opened)ClassicGame::scores(dm,list);
    layout(CRect(0,0,a->getWidth(),a->getHeight()),(int)list.size());
    if(icon.isNull())icon=a->createTextureProxy(RBX::ContentProvider::singleton().getAssetFile("textures/EpikbloxMenu.png"));
    a->setTexture(0,icon);a->rect2d(G3D::Rect2D::xywh(8,8,36,36),G3D::Color4(1,1,1,1));a->setTexture(0,NULL);
    if(ClassicNetwork::active()){
        const std::vector<std::string>& lines=ClassicNetwork::messages();int y=65;
        for(size_t i=lines.size()>4?lines.size()-4:0;i<lines.size();++i,y+=18)label(a,lines[i].substr(0,86),10,y,14);
        if(typing){fill(a,CRect(7,y-10,std::min(a->getWidth()-8,425),y+12),.15f,.85f);label(a,text+"|",13,y,15);}
    }
    if(!opened)return;
    fill(a,panel,.37f,.75f);fill(a,board,.25f,.79f);
    if(total>rows){fill(a,rail,.53f,.85f);fill(a,thumb,.70f,1);}
    int start=board.left+std::min(52,board.Width()/8);
    for(int row=0;row<rows && scroll+row<total;++row){
        const ClassicGame::Score& p=list[scroll+row];int y=board.top+row*rowHeight+rowHeight/2;
        float font=(float)std::max(10,std::min(17,board.Width()/28));
        std::string n=p.name;int maxName=std::max(5,(board.Width()/2-25)/(int)(font*.62f));
        if((int)n.size()>maxName)n=n.substr(0,maxName-2)+"..";
        label(a,n,start,y,font);label(a,number("KO's",p.knockouts),board.left+board.Width()*60/100,y,font);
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
    if(!opened && ClassicNetwork::active() && (typing || (msg==WM_CHAR && wp=='/'))){
        if(!typing){typing=true;text.clear();return true;}
        if(msg==WM_KEYDOWN && wp==VK_ESCAPE){typing=false;text.clear();return true;}
        if(msg==WM_CHAR){if(wp==13){ClassicGame::chat(text,false);typing=false;text.clear();}
            else if(wp==8){if(!text.empty())text.erase(text.size()-1);}else if(wp>=32 && wp<256 && text.size()<220)text+=(char)wp;}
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
