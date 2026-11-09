#ifndef EPIKBLOX_CLASSIC_MENU_H
#define EPIKBLOX_CLASSIC_MENU_H
#include "rbxgraphics/Adorn.h"
namespace RBX {class DataModel;}
class ClassicMenu {
    bool opened,typing;
    std::string text;
    int pressed,hot,scroll;
    bool sliding;
    int dragOffset;
    G3D::ReferenceCountedPointer<RBX::TextureProxyBase> icon;
    CRect button,panel,board,rail,thumb,actions[3];
    struct ChatRow {unsigned serial;std::string name,body;int color;};
    std::vector<ChatRow> history;
    CRect chatBox,entry,chatTrack,chatThumb;
    int chatOffset,chatRows,chatWidth,chatDrag;
    unsigned chatVersion;
    void drawChat(RBX::Adorn* a);
    int chatMax() const {return std::max(0,(int)history.size()-chatRows);}
    int rows,rowHeight,total;
    void layout(CRect bounds,int count);
    int hit(CPoint p) const;
public:
    ClassicMenu():opened(false),typing(false),pressed(-1),hot(-1),scroll(0),sliding(false),dragOffset(0),chatOffset(0),chatRows(0),chatWidth(0),chatDrag(-1),chatVersion(0),rows(0),rowHeight(26),total(0){button.SetRectEmpty();}
    bool open() const {return opened||typing;}
    bool hand(CPoint p) const {return hit(p)>=0||(!opened&&(entry.PtInRect(p)||chatThumb.PtInRect(p)));}
    void close(){opened=typing=false;text.clear();pressed=hot=-1;sliding=false;}
    void draw(RBX::Adorn* adorn,RBX::DataModel* model);
    bool input(CWnd* wnd,RBX::DataModel* model,UINT msg,WPARAM w,LPARAM l);
};
#endif
