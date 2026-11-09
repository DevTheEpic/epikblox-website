#include "ClassicPlaces.h"
#include "ClassicOutfit.h"
#include "EpikbloxDoc.h"
#include "v8datamodel/PartInstance.h"
#include "v8datamodel/ModelInstance.h"
#include "v8datamodel/SpawnLocation.h"
#include "v8datamodel/Value.h"
#include <set>
#include <fstream>
#include <shlobj.h>

namespace ClassicPlaces {
static bool quittingForTerrain=false;
bool terrainExitRequested(){return quittingForTerrain;}
void terrainError()
{
	quittingForTerrain=true;
	CDialog error(4830,AfxGetMainWnd());
	error.DoModal();
	PostQuitMessage(terrainExitCode);
}

void mountMedia()
{
	char module[MAX_PATH], local[MAX_PATH];
	if (!GetModuleFileName(NULL,module,MAX_PATH)) throw std::runtime_error("Cannot locate Studio.");
	const char prefix[]="EPIKBLOX_MEDIA:";
	const int length=sizeof(prefix)-1+64;
	std::ifstream input(module,std::ios::binary);
	char tail[length+1]={0};
	input.seekg(-length,std::ios::end);input.read(tail,length);
	if (input.gcount()!=length || strncmp(tail,prefix,sizeof(prefix)-1)!=0) return; // unpackaged developer build
	const char* revision=tail+sizeof(prefix)-1;
	if (strspn(revision,"0123456789abcdef")!=64 || FAILED(SHGetFolderPath(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,local)))
		throw std::runtime_error("Cannot locate the Studio media cache.");
	CString destination=CString(local)+"\\Epikblox\\ClassicStudio\\media\\"+revision;
	CString ready=destination+"\\ready";
	if (GetFileAttributes(ready)==INVALID_FILE_ATTRIBUTES) {
		CString directory(module);directory=directory.Left(directory.ReverseFind('\\'));
		CString helper=directory+"\\EpikbloxAvatar.exe",cmd;
		cmd.Format("\"%s\" --mount-media \"%s\" \"%s\"",(LPCTSTR)helper,module,(LPCTSTR)destination);
		STARTUPINFO startup={sizeof(startup)};PROCESS_INFORMATION process={0};
		BOOL started=CreateProcess(helper,cmd.GetBuffer(),NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,directory,&startup,&process);
		cmd.ReleaseBuffer();
		if (!started) throw std::runtime_error("Extract the complete Studio download before opening it.");
		CloseHandle(process.hThread);WaitForSingleObject(process.hProcess,INFINITE);
		DWORD status=1;GetExitCodeProcess(process.hProcess,&status);CloseHandle(process.hProcess);
		if (status || GetFileAttributes(ready)==INVALID_FILE_ATTRIBUTES) throw std::runtime_error("Could not unpack the built-in Studio media.");
	}
	SetEnvironmentVariable("EPIKBLOX_STUDIO_MEDIA",destination);
}

static CString uniqueName()
{
	GUID id; if (FAILED(CoCreateGuid(&id))) throw std::runtime_error("Cannot allocate a place ID");
	wchar_t text[40];StringFromGUID2(id,text,40);CString value(text);
	value.Trim("{}");value.MakeLower();return value;
}
static CString placesFolder()
{
	char root[MAX_PATH];
	if (FAILED(SHGetFolderPath(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,root))) throw std::runtime_error("Cannot find your local Studio folder");
	CString dir=CString(root)+"\\Epikblox\\ClassicStudio\\places";
	return dir;
}
bool isWorkingCopy(LPCTSTR filename)
{
	char full[MAX_PATH];
	DWORD count=GetFullPathName(filename,MAX_PATH,full,NULL);
	if (!count || count>=MAX_PATH) return false;
	CString path(full);
	int last=path.ReverseFind('\\');
	return last>=0 && !path.Left(last).CompareNoCase(placesFolder());
}
static CString localSnapshot()
{
	CString dir=placesFolder();
	int err=SHCreateDirectoryEx(NULL,dir,NULL);
	if (err!=ERROR_SUCCESS && err!=ERROR_ALREADY_EXISTS && err!=ERROR_FILE_EXISTS) throw std::runtime_error("Cannot create the local places folder");
	return dir+"\\"+uniqueName()+".epik";
}
static bool invoke(const char* action,const CString& file,const CString& state,const CString& title)
{
	char module[MAX_PATH]; if (!GetModuleFileName(NULL,module,MAX_PATH))return false;
	CString directory(module);directory=directory.Left(directory.ReverseFind('\\'));
	CString exe=directory+"\\EpikbloxAvatar.exe",command,display=title;
	display.Replace('"','\'');display.TrimRight("\\");
	command.Format("\"%s\" --places %s --file \"%s\" --state \"%s\" --name \"%s\"",(LPCTSTR)exe,action,(LPCTSTR)file,(LPCTSTR)state,(LPCTSTR)display);
	CString identity=file+".identity";
	command+=" --identity-out \""+identity+"\"";
	if (!ClassicOutfit::signedIn()) command+=" --guest-session";
	STARTUPINFO startup={sizeof(startup)};PROCESS_INFORMATION process={0};
	BOOL started=CreateProcess(exe,command.GetBuffer(),NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,directory,&startup,&process);
	command.ReleaseBuffer();
	if (!started) throw std::runtime_error("The website connection helper is missing. Extract the complete Epikblox Windows ZIP.");
	CloseHandle(process.hThread);CWnd* owner=AfxGetMainWnd();owner->EnableWindow(FALSE);
	for (;;) {
		DWORD result=MsgWaitForMultipleObjects(1,&process.hProcess,FALSE,INFINITE,QS_ALLINPUT);
		if (result!=WAIT_OBJECT_0+1) break;
		MSG msg;
		while (PeekMessage(&msg,NULL,0,0,PM_REMOVE)) { TranslateMessage(&msg); DispatchMessage(&msg); }
	}
	DWORD status=1;GetExitCodeProcess(process.hProcess,&status);CloseHandle(process.hProcess);
	owner->EnableWindow(TRUE);owner->SetForegroundWindow();
	if (GetFileAttributes(identity)!=INVALID_FILE_ATTRIBUTES) {
		std::ifstream in(identity);
		std::string name; std::getline(in,name); in.close();
		ClassicOutfit::setSession(name.c_str());
		DeleteFile(identity);
	}
	return status==0;
}
CString importPlace(LPCTSTR path)
{
	std::ifstream input(path,std::ios::binary);if (!input) return "";
	char marker[8]={0};input.read(marker,8);
	bool convert=input.gcount()==8 && !memcmp(marker,"<roblox!",8);
	if (!convert) {
		input.clear();input.seekg(0);
		std::string previous;char block[16384];
		while (input && !convert) {
			input.read(block,sizeof(block));std::string sample=previous+std::string(block,(size_t)input.gcount());
			convert=sample.find("Terrain")!=std::string::npos;
			previous=sample.substr(sample.size()>32?sample.size()-32:0);
		}
	}
	if (!convert) return "";
	char module[MAX_PATH];if (!GetModuleFileName(NULL,module,MAX_PATH)) throw std::runtime_error("Cannot find the Studio helper");
	CString dir(module);dir=dir.Left(dir.ReverseFind('\\'));
	CString output=localSnapshot(),exe=dir+"\\EpikbloxAvatar.exe",command;
	command.Format("\"%s\" --import-place \"%s\" \"%s\"",(LPCTSTR)exe,path,(LPCTSTR)output);
	STARTUPINFO startup={sizeof(startup)};PROCESS_INFORMATION process={0};
	BOOL started=CreateProcess(exe,command.GetBuffer(),NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,dir,&startup,&process);command.ReleaseBuffer();
	if (!started) throw std::runtime_error("Could not start the place importer");
	CloseHandle(process.hThread);
	CWaitCursor busy;
	WaitForSingleObject(process.hProcess,INFINITE);
	DWORD result=1;GetExitCodeProcess(process.hProcess,&result);CloseHandle(process.hProcess);
	if (result==terrainExitCode) {DeleteFile(output);terrainError();throw TerrainPlace();}
	if (result) {
		std::string message;std::ifstream error(output+".error");std::getline(error,message);error.close();
		DeleteFile(output+".error");DeleteFile(output);
		throw std::runtime_error(message.empty()?"Could not import this place":message);
	}
	return output;
}

bool welcome()
{
	try {
		CString path=localSnapshot();
		return invoke("welcome",path,path+".cloud.json","");
	} catch (const std::exception& error) {
		AfxMessageBox(error.what());
		return false;
	}
}

static HANDLE connectionWorker=NULL;
static CString statusFile;

void startConnection()
{
	if (connectionWorker) return;
	char module[MAX_PATH];if (!GetModuleFileName(NULL,module,MAX_PATH)) return;
	CString dir(module);dir=dir.Left(dir.ReverseFind('\\'));
	try {statusFile=placesFolder()+"\\"+uniqueName()+".status";} catch (...) {return;}
	CString helper=dir+"\\EpikbloxAvatar.exe",command;
	command.Format("\"%s\" --connection \"%s\" %lu",(LPCTSTR)helper,(LPCTSTR)statusFile,GetCurrentProcessId());
	STARTUPINFO startup={sizeof(startup)};PROCESS_INFORMATION process={0};
	if (CreateProcess(helper,command.GetBuffer(),NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,dir,&startup,&process)) {
		CloseHandle(process.hThread);connectionWorker=process.hProcess;
	}
	command.ReleaseBuffer();
}

bool canPlay()
{
	if (!connectionWorker || WaitForSingleObject(connectionWorker,0)!=WAIT_TIMEOUT) return false;
	static DWORD checked=0;
	static bool ready=false;
	DWORD now=GetTickCount();
	if (checked && now-checked<500) return ready;
	checked=now;
	WIN32_FILE_ATTRIBUTE_DATA attr;FILETIME current;
	GetSystemTimeAsFileTime(&current);
	ULARGE_INTEGER stamp,modified;
	stamp.LowPart=current.dwLowDateTime;stamp.HighPart=current.dwHighDateTime;
	ready=false;
	if (GetFileAttributesEx(statusFile,GetFileExInfoStandard,&attr)) {
		modified.LowPart=attr.ftLastWriteTime.dwLowDateTime;modified.HighPart=attr.ftLastWriteTime.dwHighDateTime;
		if (stamp.QuadPart>=modified.QuadPart && stamp.QuadPart-modified.QuadPart<=220000000i64) {
			std::ifstream result(statusFile);
			ready=result.get()=='1';
		}
	}
	return ready;
}

typedef RBX::Value<std::string,RBX::sStringValue> CloudId;
static void markObjects(RBX::Instance* parent,std::set<std::string>& used)
{
	const unsigned count=parent->numChildren();
	for (unsigned i=0;i<count;++i) {
		RBX::Instance* child=parent->getChild(i);
		if (!dynamic_cast<RBX::PartInstance*>(child) && !dynamic_cast<RBX::ModelInstance*>(child)) continue;
		if (child->findFirstChildByName("__EpikbloxTerrainSource")) continue;
		CloudId* tag=dynamic_cast<CloudId*>(child->findFirstChildByName("__EpikbloxPlaceObjectId"));
		if (!tag) {
			boost::shared_ptr<CloudId> value=RBX::Creatable<RBX::Instance>::create<CloudId>();
			value->setName("__EpikbloxPlaceObjectId");value->setParent(child);tag=value.get();
		}
		std::string id=tag->getValue();
		if (id.empty() || used.count(id)) {
			if (dynamic_cast<RBX::SpawnLocation*>(child) && !used.count("spawn")) id="spawn";
			else id=(LPCTSTR)uniqueName();
			CloudId::desc_Value.setValue(tag,id);
		}
		used.insert(id);
		markObjects(child,used);
	}
}
void open()
{
	try {
		CString file=localSnapshot();
		if (!invoke("open",file,file+".cloud.json","")) return;
		CDocument* doc=AfxGetApp()->OpenDocumentFile(file);
		CString titleFile=file+".title";
		if (doc) {
			std::ifstream input(titleFile,std::ios::binary);
			std::string title;
			std::getline(input,title);
			if (!title.empty() && title.size()<1024) {
				wchar_t wide[1024];
				if (MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,title.c_str(),-1,wide,1024)) doc->SetTitle(CString(wide));
			}
		}
		DeleteFile(titleFile);
	} catch (const std::exception& e) { AfxMessageBox(e.what()); }
}
void save(CEpikbloxDoc* doc,CString& state,bool publish)
{
	CString file;
	try {
		if (doc->FUN_00403290()->create<RBX::RunService>()->getRunState()!=RBX::RS_NORMAL)
			throw std::runtime_error("Stop the play test before saving your place to the website.");
		file=localSnapshot();
		if (state.IsEmpty()) state=file+".cloud.json";
		{
			RBX::DataModel::Lock lock(doc->FUN_00403290());
			std::set<std::string> ids;markObjects(doc->FUN_00403290()->getWorkspace(),ids);
			if (FAILED(doc->getWorkspaceInterface()->SaveToFile(CComBSTR(file)))) throw std::runtime_error("Could not serialize the active place.");
		}
		invoke(publish?"publish":"save",file,state,doc->GetTitle());
	} catch (const std::exception& e) { AfxMessageBox(e.what()); }
	if (!file.IsEmpty()) DeleteFile(file);
}
}
