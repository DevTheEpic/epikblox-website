#pragma once
#include <string>

namespace ClassicOutfit {
CString cachedPath(const CString& name);
void initialize();
void setSession(const CString& name);
bool signedIn();
void choose();
std::string resolve(std::string& playerName);
}
