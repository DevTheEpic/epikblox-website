#ifndef EPIKBLOX_CLASSIC_SKY_FOLDER_H
#define EPIKBLOX_CLASSIC_SKY_FOLDER_H
#include "util/ContentProvider.h"
namespace RBX {
inline std::string classicSkyFolder()
{
	std::string path=ContentProvider::singleton().getAssetFile("sky/null_plainsky512_ft.jpg");
	return path.substr(0,path.find_last_of("/\\")+1);
}
}
#endif
