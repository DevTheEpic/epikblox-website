#include "ClassicLogin.h"
#include "ClassicPlaces.h"
#include "StudioEdit.h"
#include "v8datamodel/Selection.h"
#include "v8xml/SerializerV2.h"
#include "v8xml/XmlSerializer.h"
#include "ClassicOutfit.h"
#include "EpikbloxDoc.h"
#include <fstream>
#include <sstream>
#include <shlobj.h>

namespace ClassicPlaces {
static bool quittingForTerrain=false;
bool terrainExitRequested(){return quittingForTerrain;}
void terrainError()
{
	quittingForTerrain=true;
	ClassicDialogs::message(AfxGetMainWnd()->GetSafeHwnd(),L"This game contains terrain",L"Terrain games cannot run in this release. Close this message to exit EPIKBLOX.",MB_OK|MB_ICONERROR);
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
struct CloudTask {
	HANDLE process,input,output,job;
	bool retry,busy;
	std::string pending;
	CloudTask():process(NULL),input(NULL),output(NULL),job(NULL),retry(false),busy(false){}
	~CloudTask(){if(job)CloseHandle(job);if(process)CloseHandle(process);if(input)CloseHandle(input);if(output)CloseHandle(output);}
};
static std::wstring dialogText(const std::string& token)
{
	if(token=="-")return L"";
	if(token.size()%2 || token.size()>65536 || token.find_first_not_of("0123456789abcdef")!=std::string::npos)
		throw std::runtime_error("Invalid website dialog text.");
	std::string bytes;
	for(size_t i=0;i<token.size();i+=2)bytes+=(char)strtoul(token.substr(i,2).c_str(),NULL,16);
	if(bytes.find('\0')!=std::string::npos)throw std::runtime_error("Invalid website dialog text.");
	int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,bytes.data(),(int)bytes.size(),NULL,0);
	if(n<=0)throw std::runtime_error("Invalid website dialog text.");
	std::wstring text(n,L' ');MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,bytes.data(),(int)bytes.size(),&text[0],n);return text;
}
static std::string dialogReply(const std::wstring& text)
{
	if(text.empty())return "OK -\n";
	int n=WideCharToMultiByte(CP_UTF8,0,text.data(),(int)text.size(),NULL,0,NULL,NULL);
	std::string bytes(n,' ');WideCharToMultiByte(CP_UTF8,0,text.data(),(int)text.size(),&bytes[0],n,NULL,NULL);
	const char* digits="0123456789abcdef";std::string result="OK ";
	for(int i=0;i<n;++i){unsigned char c=bytes[i];result+=digits[c>>4];result+=digits[c&15];}
	return result+"\n";
}
static std::string answerCloud(HWND owner,CloudTask& task,const std::string& request)
{
	std::istringstream stream(request);std::string op,word;stream>>op;
	if(op=="SIGNIN"){
		CString name;
		return ClassicLogin::welcome(name,false,owner)? "OK -\n":"CANCEL\n";
	}
	std::vector<std::wstring> fields;
	while(stream>>word)fields.push_back(dialogText(word));
	if(fields.size()<2)throw std::runtime_error("Invalid website dialog request.");
	const wchar_t* title=fields[0].c_str();const wchar_t* label=fields[1].c_str();
	if(op=="INPUT" && fields.size()==3)return ClassicDialogs::prompt(owner,title,label,fields[2])?dialogReply(fields[2]):"CANCEL\n";
	if(op=="CHOOSE" && fields.size()>2){
		std::vector<std::wstring> choices(fields.begin()+2,fields.end());
		int choice=ClassicDialogs::choose(owner,title,label,choices);if(choice<0)return "CANCEL\n";
		std::wostringstream index;index<<choice;return dialogReply(index.str());
	}
	if(op=="CONFIRM")return ClassicDialogs::message(owner,title,label,MB_OKCANCEL)==IDOK?"OK -\n":"CANCEL\n";
	if(op=="ERROR"){task.retry=ClassicDialogs::message(owner,title,label,MB_RETRYCANCEL|MB_ICONERROR)==IDRETRY;return "OK -\n";}
	if(op=="INFO"){ClassicDialogs::message(owner,title,label,MB_OK);return "OK -\n";}
	throw std::runtime_error("Unsupported website dialog request.");
}
static INT_PTR CALLBACK cloudDialog(HWND window,UINT msg,WPARAM w,LPARAM l)
{
	CloudTask* task=(CloudTask*)GetWindowLongPtrW(window,GWLP_USERDATA);
	if(msg==WM_INITDIALOG){
		task=(CloudTask*)l;SetWindowLongPtrW(window,GWLP_USERDATA,(LONG_PTR)task);
		SetDlgItemTextW(window,4891,L"Epikblox places");SetDlgItemTextW(window,4892,L"Connecting to your places...");
		ShowWindow(GetDlgItem(window,4894),SW_HIDE);SetTimer(window,1,40,NULL);return TRUE;
	}
	if(!task || msg!=WM_TIMER || task->busy)return FALSE;
	task->busy=true;
	try{
		char bytes[8192];DWORD available=0,n=0;
		for(int read=0;read<32 && PeekNamedPipe(task->output,NULL,0,NULL,&available,NULL) && available;++read){
			if(!ReadFile(task->output,bytes,std::min((DWORD)sizeof(bytes),available),&n,NULL)||!n)break;
			task->pending.append(bytes,n);
			if(task->pending.size()>1024*1024+2)throw std::runtime_error("The place list is too large.");
		}
		size_t pos;
		while((pos=task->pending.find('\n'))!=std::string::npos){
			std::string request=task->pending.substr(0,pos);task->pending.erase(0,pos+1);
			std::string response=answerCloud(GetParent(window),*task,request);
			for(size_t sent=0;sent<response.size();sent+=n)
				if(!WriteFile(task->input,response.data()+sent,(DWORD)(response.size()-sent),&n,NULL)||!n)throw std::runtime_error("The website dialog connection closed.");
			SetDlgItemTextW(window,4892,L"Waiting for the website...");
		}
		if(WaitForSingleObject(task->process,0)==WAIT_OBJECT_0){
			DWORD status=1;GetExitCodeProcess(task->process,&status);
			KillTimer(window,1);ClassicDialogs::finish(window,status==0?IDOK:task->retry?IDRETRY:IDCANCEL);
		}
	}catch(const std::exception& e){
		KillTimer(window,1);ClassicDialogs::message(GetParent(window),L"Epikblox places",CStringW(e.what()),MB_OK|MB_ICONERROR);
		ClassicDialogs::finish(window,IDCANCEL);
	}
	task->busy=false;return TRUE;
}
static int runCloud(LPCTSTR exe,CString command,LPCTSTR directory){
	CloudTask task;SECURITY_ATTRIBUTES sa={sizeof(sa),NULL,TRUE};HANDLE input=NULL,output=NULL;
	if(!CreatePipe(&input,&task.input,&sa,8192))throw std::runtime_error("Cannot open the website connection.");
	if(!CreatePipe(&task.output,&output,&sa,8192)){CloseHandle(input);throw std::runtime_error("Cannot open the website connection.");}
	SetHandleInformation(task.input,HANDLE_FLAG_INHERIT,0);SetHandleInformation(task.output,HANDLE_FLAG_INHERIT,0);
	STARTUPINFO si={sizeof(si)};si.dwFlags=STARTF_USESTDHANDLES;si.hStdInput=input;si.hStdOutput=output;
	HANDLE errors=CreateFile(_T("NUL"),GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,NULL);
	si.hStdError=errors;
	PROCESS_INFORMATION pi={0};task.job=CreateJobObject(NULL,NULL);
	BOOL started=CreateProcess(exe,command.GetBuffer(),NULL,NULL,TRUE,CREATE_NO_WINDOW|CREATE_SUSPENDED,NULL,directory,&si,&pi);
	command.ReleaseBuffer();CloseHandle(input);CloseHandle(output);if(errors!=INVALID_HANDLE_VALUE)CloseHandle(errors);
	if(!started)throw std::runtime_error("The website helper could not start. Extract the complete Studio download.");
	task.process=pi.hProcess;
	JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits={0};limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
	if(task.job && SetInformationJobObject(task.job,JobObjectExtendedLimitInformation,&limits,sizeof(limits)))AssignProcessToJobObject(task.job,pi.hProcess);
	ResumeThread(pi.hThread);CloseHandle(pi.hThread);
	return ClassicDialogs::run(AfxGetMainWnd()->GetSafeHwnd(),4890,cloudDialog,(LPARAM)&task);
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
	command+=" --native-dialogs";
	int result;do{result=runCloud(exe,command,directory);}while(result==IDRETRY);
	if (GetFileAttributes(identity)!=INVALID_FILE_ATTRIBUTES) {
		std::ifstream in(identity);
		std::string name; std::getline(in,name); in.close();
		ClassicOutfit::setSession(name.c_str());
		DeleteFile(identity);
	}
	return result==IDOK;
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
		CString identity;
		if(!ClassicLogin::welcome(identity))return false;
		ClassicOutfit::setSession(identity);
		return true;
	} catch (const std::exception& error) {
		AfxMessageBox(error.what());
		return false;
	}
}

static HANDLE connectionWorker=NULL;
static CString statusFile;
static DWORD statusChecked=0;
static bool playReady=false;

void startConnection()
{
	if (connectionWorker) {
		if (WaitForSingleObject(connectionWorker,0)==WAIT_TIMEOUT) return;
		CloseHandle(connectionWorker);
		connectionWorker=NULL;
		DeleteFile(statusFile);
		statusChecked=0;
		playReady=false;
	}
	static DWORD lastAttempt=0;
	DWORD now=GetTickCount();
	if (lastAttempt && now-lastAttempt<10000) return;
	lastAttempt=now;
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
	startConnection();
	if (!connectionWorker) return false;
	DWORD now=GetTickCount();
	if (statusChecked && now-statusChecked<500) return playReady;
	statusChecked=now;
	WIN32_FILE_ATTRIBUTE_DATA attr;FILETIME current;
	GetSystemTimeAsFileTime(&current);
	ULARGE_INTEGER stamp,modified;
	stamp.LowPart=current.dwLowDateTime;stamp.HighPart=current.dwHighDateTime;
	playReady=false;
	if (GetFileAttributesEx(statusFile,GetFileExInfoStandard,&attr)) {
		modified.LowPart=attr.ftLastWriteTime.dwLowDateTime;modified.HighPart=attr.ftLastWriteTime.dwHighDateTime;
		if (stamp.QuadPart>=modified.QuadPart && stamp.QuadPart-modified.QuadPart<=220000000i64) {
			HANDLE file=CreateFile(statusFile,GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
				NULL,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,NULL);
			if (file!=INVALID_HANDLE_VALUE) {
				char value=0;DWORD count=0;
				playReady=ReadFile(file,&value,1,&count,NULL) && count==1 && value=='1';
				CloseHandle(file);
			}
		}
	}
	return playReady;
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
static void verifyModelTree(RBX::Instance* node,unsigned& count,unsigned depth)
{
    if(depth>55 || ++count>2000)throw std::runtime_error("A shared model may contain 2,000 objects nested up to 55 levels.");
    if(!RBX::Instance::propArchivable.getValue(node))throw std::runtime_error("The model contains an object with Archivable turned off. Enable it before sharing.");
    for(unsigned i=0;i<node->numChildren();++i)verifyModelTree(node->getChild(i),count,depth+1);
}

void toolboxModel(CEpikbloxDoc* doc,bool sharing)
{
    boost::shared_ptr<RBX::DataModel> model=doc->FUN_00403290();
    CString file=localSnapshot(),title;
    struct Cleanup{CString file;~Cleanup(){DeleteFile(file);}} cleanup={file};
    if(sharing){
        RBX::DataModel::Lock lock(model);
        RBX::Selection* selection=model->create<RBX::Selection>();
        if(selection->size()!=1 || selection->front()->getClassName().toString()!="Model")
            throw std::runtime_error("Select one Model in Explorer. Group several parts first if you want to share them together.");
        unsigned count=0;verifyModelTree(selection->front().get(),count,0);
        title=selection->front()->getName().c_str();
        if(FAILED(doc->getWorkspaceInterface()->SaveSelectionToFile(CComBSTR(file))))
            throw std::runtime_error("Could not serialize the selected model.");
    }
    if(!invoke(sharing?"model-share":"model-browse",file,file+".state",title) || sharing)return;
    RBX::DataModel::Lock lock(model);
    std::ifstream input(file,std::ios::binary);
    if(!input)throw std::runtime_error("The Toolbox download could not be opened.");
    TextXmlParser parser(input.rdbuf());std::auto_ptr<XmlElement> root=parser.parse();
    std::vector<boost::shared_ptr<RBX::Instance> > objects;
    SerializerV2().loadInstances(root.get(),objects);
    if(objects.size()!=1 || objects[0]->getClassName().toString()!="Model")throw std::runtime_error("The shared entry does not contain one model.");
    StudioEdit::place(model.get(),objects[0].get());StudioEdit::insert(model.get(),model->getWorkspace(),objects[0]);
}

void save(CEpikbloxDoc* doc,CString& state,bool publish)
{
	CString file;
	try {
		if (doc->testing() || doc->FUN_00403290()->create<RBX::RunService>()->getRunState()!=RBX::RS_NORMAL)
			throw std::runtime_error("Stop the play test before saving your place to the website.");
		file=localSnapshot();
		if (state.IsEmpty()) state=file+".cloud.json";
		{
			RBX::DataModel::Lock lock(doc->FUN_00403290());
			if (FAILED(doc->getWorkspaceInterface()->SaveToFile(CComBSTR(file)))) {
				CComPtr<IErrorInfo> error;
				CComBSTR detail;
				if (GetErrorInfo(0,&error)==S_OK && error && SUCCEEDED(error->GetDescription(&detail)) && detail.Length())
					throw std::runtime_error((LPCTSTR)CString(detail));
				throw std::runtime_error("Could not write the place snapshot for upload.");
			}
		}
		invoke(publish?"publish":"save",file,state,doc->GetTitle());
	} catch (const std::exception& e) { AfxMessageBox(e.what()); }
	if (!file.IsEmpty()) DeleteFile(file);
}
}
