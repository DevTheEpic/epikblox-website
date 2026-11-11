#ifndef EPIKBLOX_CLASSIC_NETWORK_H
#define EPIKBLOX_CLASSIC_NETWORK_H
#include "ClassicGame.h"
namespace ClassicNetwork {
struct ChatLine {
    unsigned serial;std::string name,text;int color;
    ChatLine(unsigned s,const std::string& n,const std::string& t,int c):serial(s),name(n),text(t),color(c){}
};
bool connect(int port=0,const char* key=NULL);
bool active();
void started(RBX::DataModel* model);
void loadPlace(std::istream& input,RBX::DataModel* model);
void update(RBX::DataModel* model);
void close();
const std::vector<ChatLine>& messages();
void reset();
void jump(RBX::DataModel* model);
void activate(RBX::DataModel* model,bool down,int x,int y,int width,int height);
void chat(const std::string& text,bool safe);
void scores(std::vector<ClassicGame::Score>& result);
}
#endif
