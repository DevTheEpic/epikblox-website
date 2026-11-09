#pragma once
class CEpikbloxDoc;
namespace ClassicPlaces {
enum { terrainExitCode=86 };
struct TerrainPlace {};
bool terrainExitRequested();
void terrainError();
void mountMedia();
bool isWorkingCopy(LPCTSTR filename);
CString importPlace(LPCTSTR path);
bool welcome();
void startConnection();
bool canPlay();
void open();
void save(CEpikbloxDoc* doc,CString& state,bool publish);
}
