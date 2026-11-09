#ifndef EPIKBLOX_CLASSIC_NETWORK_H
#define EPIKBLOX_CLASSIC_NETWORK_H
#include "ClassicGame.h"
namespace ClassicNetwork {
bool connect();
bool active();
void started();
void update(RBX::DataModel* model);
void close();
const std::vector<std::string>& messages();
void reset();
void equip(int slot);
void activate(RBX::DataModel* model,bool down);
void chat(const std::string& text,bool safe);
void scores(std::vector<ClassicGame::Score>& result);
}
#endif
