#include "ClassicOutfit.h"
#include "network/Player.h"
#include "util/StandardOut.h"
#include <shlobj.h>
#include <fstream>

namespace ClassicOutfit {
static const UINT dialogId=4800, nameId=4801;
static HANDLE worker=NULL;
static CString activeUser;
static DWORD lastStart=0;
static CString sessionUser;
static bool sessionChosen=false;

static bool validName(const CString& name)
{
	if (name.IsEmpty() || name.GetLength()>32) return false;
	return name.SpanIncluding("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-")==name;
}

static CString preferred()
{
	if (sessionChosen) return sessionUser;
	char overrideName[34]={0};
	DWORD n=GetEnvironmentVariable("EPIKBLOX_STUDIO_AVATAR",overrideName,sizeof(overrideName));
	if (n && n<sizeof(overrideName) && validName(overrideName)) return overrideName;

	return "";
}

static CString cacheFolder()
{
	char path[MAX_PATH];
	if (FAILED(SHGetFolderPath(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,path))) return "";
	return CString(path)+"\\Epikblox\\ClassicStudio\\avatars";
}

static CString existing(CString name)
{
	name.MakeLower();
	CString directory=cacheFolder()+"\\"+name+"\\";
	std::ifstream in(directory+"current.txt");
	std::string revision;
	if (!(in>>revision) || revision.size()!=24 || revision.find_first_not_of("0123456789abcdef")!=std::string::npos) return "";
	CString file=directory+revision.c_str()+"\\character.rbxm";
	return GetFileAttributes(file)!=INVALID_FILE_ATTRIBUTES ? file : CString();
}

CString cachedPath(const CString& name) {return validName(name)?existing(name):CString();}

static void refresh(const CString& name)
{
	if (!validName(name) || cacheFolder().IsEmpty()) return;
	if (worker && activeUser.CompareNoCase(name)==0 && GetTickCount()-lastStart<30000) return;
	if (worker) { CloseHandle(worker); worker=NULL; }
	char module[MAX_PATH];
	if (!GetModuleFileName(NULL,module,MAX_PATH)) return;
	CString directory(module);directory=directory.Left(directory.ReverseFind('\\'));
	CString exe=directory+"\\EpikbloxAvatar.exe";
	CString command;
	command.Format("\"%s\" --assets \"%s\\Epikblox Assets\" --cache \"%s\" --user \"%s\"", (LPCTSTR)exe,(LPCTSTR)directory,(LPCTSTR)cacheFolder(),(LPCTSTR)name);
	STARTUPINFO startup={sizeof(startup)};
	PROCESS_INFORMATION process={0};
	startup.dwFlags=STARTF_USESHOWWINDOW;
	startup.wShowWindow=SW_HIDE;
	BOOL started=CreateProcess(exe,command.GetBuffer(),NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,directory,&startup,&process);
	command.ReleaseBuffer();
	if (started) {
		CloseHandle(process.hThread);worker=process.hProcess;activeUser=name;lastStart=GetTickCount();
	} else RBX::StandardOut::singleton()->print(RBX::MESSAGE_WARNING,"The Epikblox outfit helper could not start");
}

void setSession(const CString& name)
{
	sessionChosen=true;
	sessionUser=validName(name) ? name : "";
	refresh(sessionUser);
}

bool signedIn()
{
	return !sessionUser.IsEmpty();
}

void initialize()
{
	RBX::Network::Player::localAvatarResolver=&resolve;
	refresh(preferred());
}

std::string resolve(std::string& playerName)
{
	CString name=preferred();
	if (!validName(name)) { playerName="Guest"; return ""; }
	refresh(name);
	CString file=existing(name);
	// The original cache predates the taller logo and per-pixel plastic masks.
	CString gloss=file.IsEmpty()?CString():file.Left(file.ReverseFind('\\')+1)+"Head.png.gloss.png";
	if ((gloss.IsEmpty() || GetFileAttributes(gloss)==INVALID_FILE_ATTRIBUTES) && worker && activeUser.CompareNoCase(name)==0) {
		CWaitCursor busy;
		WaitForSingleObject(worker,25000);
		file=existing(name);
	}
	playerName=(LPCTSTR)name;
	if (file.IsEmpty()) RBX::StandardOut::singleton()->print(RBX::MESSAGE_WARNING,"Could not load the outfit for %s", (LPCTSTR)name);
	return (LPCTSTR)file;
}
}
