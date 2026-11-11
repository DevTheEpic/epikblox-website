#ifndef UTIL_CLASSIC_SKY_MEDIA_H
#define UTIL_CLASSIC_SKY_MEDIA_H

#include "util/ContentProvider.h"
#include "v8datamodel/Sky.h"
#include <stdexcept>

namespace RBX {

inline bool waitingForSkyImages(Sky* sky)
{
    if (!sky) return false;
    const TextureId* faces[] = {&sky->skyFt,&sky->skyBk,&sky->skyUp,&sky->skyDn,&sky->skyRt,&sky->skyLf};
    bool waiting = false;
    ContentProvider& provider = ContentProvider::singleton();
    for (size_t i=0;i<6;++i) {
        const TextureId& id = *faces[i];
        if (!id.isRegisteredAsset() || provider.hasContent(id) || provider.isUrlBad(id.c_str())) continue;
        std::string path;
        if (!provider.requestContentFile(id,path)) waiting = true;
    }
    return waiting;
}

inline std::string skyImageFile(const ContentId& id)
{
    std::string path;
    if (!ContentProvider::singleton().requestContentFile(id,path))
        throw std::runtime_error("The requested Epikblox sky image is unavailable.");
    return path;
}

}

#endif
