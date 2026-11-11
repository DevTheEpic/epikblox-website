#ifndef EPIKBLOX_CLASSIC_RIG_H
#define EPIKBLOX_CLASSIC_RIG_H
#include "humanoid/Humanoid.h"
#include "v8datamodel/PartInstance.h"
namespace ClassicRig {
inline float floorToTorso(RBX::Humanoid* h) {
    if(!h || !h->getTorso())return 3.f;
    RBX::PartInstance* leg=h->getLeftLeg()?h->getLeftLeg():h->getRightLeg();
    return .5f*h->getTorso()->getPartSizeXml().y+(leg?leg->getPartSizeXml().y:2.f);
}
}
#endif
