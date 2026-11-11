#ifndef EPIKBLOX_CLASSIC_GAME_H
#define EPIKBLOX_CLASSIC_GAME_H
#include <string>
#include <boost/shared_ptr.hpp>
#include <vector>
namespace RBX { class DataModel; }
namespace ClassicGame {
struct Score {
    std::string name;
    int knockouts, wipeouts,color;
    Score(const std::string& n="",int k=0,int w=0,int c=0xe2e2e2):name(n),knockouts(k),wipeouts(w),color(c){}
};
bool playerMode();
void startSimulation(const boost::shared_ptr<RBX::DataModel>& model);
BOOL start(CWinApp* application);
void leave(RBX::DataModel* model);
void disconnected(RBX::DataModel* model);
void reset(RBX::DataModel* model);
void update(RBX::DataModel* model);
void activateTool(RBX::DataModel* model,bool down,int x,int y,int width,int height);
bool chat(const std::string& text,bool safe);
void scores(RBX::DataModel* model,std::vector<Score>& result);
}
#endif
