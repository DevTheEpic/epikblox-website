#include "ClassicWindow.h"
#include "ClassicProtocol.h"
#include "Epikblox.h"
#include "ClassicOutfit.h"
#include "ClassicPlaces.h"
#include "ClassicGame.h"
#include "ClassicDialogs.h"
#include "ClassicCrash.h"

#include "AboutEpikbloxDialog.h"
#include "App.h"
#include "BrowserView.h"
#include "ChildFrm.h"
#include "DHTMLWindow.h"
#include "InstanceExplorer.h"
#include "LogManager.h"
#include "MainFrm.h"
#include "NullDoc.h"
#include "ObjectBrowser.h"
#include "ReflectionMetadata.h"
#include "RenderSettings.h"
#include "EpikbloxDoc.h"
#include "EpikbloxReportView.h"
#include "EpikbloxView.h"
#include "ScriptDoc.h"
#include "VersionInfo.h"
#include "network/API.h"
#include "script/Script.h"
#include "security/SecurityContext.h"
#include "util/ContentProvider.h"
#include "util/Profiling.h"
#include "util/StandardOut.h"
#include "v8datamodel/DebugSettings.h"
#include "v8datamodel/GameSettings.h"
#include "v8datamodel/GlobalSettings.h"
#include "v8datamodel/factoryregistration.h"

#include <afxpriv.h>
#include <algorithm>
#include <atlcom.h>
#include <exdispid.h>
#include <functional>
#include <shlwapi.h>
#include <stdexcept>

class CEpikbloxModule : public ATL::CAtlMfcModule
{
public:
	DECLARE_REGISTRY_APPID_RESOURCEID(103, "{694CB5CE-500C-56ED-BB11-0B842DC17D69}");
};

extern "C" void ep_discord_start_for_role(DWORD,BOOL);
extern "C" void ep_discord_stop();

CEpikbloxModule _AtlModule;

// GLOBAL: ROBLOX 0x00954290
CString g_unk0x00954290;

// GLOBAL: ROBLOX 0x00954294
static boost::scoped_ptr<std::runtime_error> g_unk0x00954294;

// SIZE 0x90
class CRbxDocTemplate : public CMultiDocTemplate
{
public:
	CRbxDocTemplate(UINT nIDResource, CRuntimeClass* pDocClass, CRuntimeClass* pFrameClass, CRuntimeClass* pViewClass)
		: CMultiDocTemplate(nIDResource, pDocClass, pFrameClass, pViewClass)
	{
	}

	virtual CDocument* OpenDocumentFile(LPCTSTR path,BOOL visible=TRUE);
	virtual CFrameWnd* CreateNewFrame(CDocument* pDoc, CFrameWnd* pOther); // vtable+0x78
};

DECOMP_SIZE_ASSERT(CRbxDocTemplate, 0x90)

// SIZE 0x98
class CRbxPlayDocTemplate : public CMultiDocTemplate
{
public:
	CRbxPlayDocTemplate(
		UINT nIDResource, CRuntimeClass* pDocClass, CRuntimeClass* pFrameClass, CRuntimeClass* pViewClass
	)
		: CMultiDocTemplate(nIDResource, pDocClass, pFrameClass, pViewClass), m_unk0x90(NULL)
	{
	}

	virtual CDocument* OpenDocumentFile(LPCTSTR path,BOOL visible=TRUE);
	virtual void SetDefaultTitle(CDocument* doc);
	virtual void RemoveDocument(CDocument* pDoc);                          // vtable+0x68
	virtual CFrameWnd* CreateNewFrame(CDocument* pDoc, CFrameWnd* pOther); // vtable+0x78

private:
	CDocument* m_unk0x90; // 0x90
	CString m_unk0x94;    // 0x94
};

DECOMP_SIZE_ASSERT(CRbxPlayDocTemplate, 0x98)

// SIZE 0x30
class CIDEDocManager : public CDocManager
{
public:
	CIDEDocManager(bool p_unk0x04);

	virtual BOOL DoPromptFileName(
		CString& fileName, UINT nIDSTitle, DWORD lFlags, BOOL bOpenFileDialog, CDocTemplate* pTemplate
	);                        // vtable+0x34
	virtual void OnFileNew(); // vtable+0x3c

	CRbxDocTemplate* m_unk0x20;     // 0x20
	CRbxPlayDocTemplate* m_unk0x24; // 0x24
	CRbxDocTemplate* m_unk0x28;     // 0x28
	CRbxDocTemplate* m_unk0x2c;     // 0x2c
};

DECOMP_SIZE_ASSERT(CIDEDocManager, 0x30)

// SIZE 0x24
class CBrowserDocManager : public CDocManager
{
public:
	CBrowserDocManager();

	CSingleDocTemplate* m_unk0x20; // 0x20
};

DECOMP_SIZE_ASSERT(CBrowserDocManager, 0x24)

// clang-format off
BEGIN_MESSAGE_MAP(CEpikbloxApp, CWinApp)
	ON_COMMAND(ID_APP_ABOUT, OnAppAbout)
	ON_COMMAND(ID_FILE_NEW, CWinApp::OnFileNew)
	ON_COMMAND(ID_FILE_OPEN, CWinApp::OnFileOpen)
	ON_COMMAND(ID_FILE_PRINT_SETUP, CWinApp::OnFilePrintSetup)
	ON_COMMAND(ID_HELP, FUN_0044dc90)
	ON_UPDATE_COMMAND_UI(ID_HELP, FUN_00453eb0)
	ON_COMMAND(0x80de, FUN_0044e270)
	ON_UPDATE_COMMAND_UI(0x80de, FUN_00453eb0)
	ON_THREAD_MESSAGE(WM_USER + 2, FUN_0044d450)
	ON_COMMAND(4810, OnChooseAvatar)
	ON_COMMAND(4811, OnOpenCloud)
	ON_COMMAND(0x80f1, FUN_0044e290)
	ON_UPDATE_COMMAND_UI(0x80f1, FUN_004510b0)
	ON_COMMAND(0x8101, FUN_00451100)
END_MESSAGE_MAP()
// clang-format on

// STUB: ROBLOX 0x0044d450
void CEpikbloxApp::FUN_0044d450(WPARAM p_unk0x04, LPARAM p_unk0x08)
{
	STUB(0x44d450);
}

// FUNCTION: ROBLOX 0x0044d4a0
static void FUN_0044d4a0()
{
	WNDCLASS wc;
	wc.style = CS_HREDRAW | CS_VREDRAW;
	wc.lpfnWndProc = DefWindowProc;
	wc.cbClsExtra = 0;
	wc.cbWndExtra = 0;
	wc.hInstance = AfxGetInstanceHandle();
	wc.hIcon = LoadIcon(NULL, IDI_APPLICATION);
	wc.hCursor = LoadCursor(NULL, IDC_ARROW);
	wc.hbrBackground = NULL;
	wc.lpszMenuName = "Menu";
	wc.lpszClassName = "Epikblox-ATOM";
	RegisterClass(&wc);

	CFrameWnd* frame = static_cast<CFrameWnd*>(RUNTIME_CLASS(CFrameWnd)->CreateObject());
	frame->Create(wc.lpszClassName, "Epikblox");
}

// FUNCTION: ROBLOX 0x0044d550
CBrowserDocManager::CBrowserDocManager()
{
	m_unk0x20 = new CSingleDocTemplate(
		185, RUNTIME_CLASS(CBrowserDoc), RUNTIME_CLASS(CBrowserFrameWnd), RUNTIME_CLASS(CPlayBrowserView)
	);
	AddDocTemplate(m_unk0x20);
}

// FUNCTION: ROBLOX 0x0044d5f0
void CRbxPlayDocTemplate::RemoveDocument(CDocument* pDoc)
{
	CMultiDocTemplate::RemoveDocument(pDoc);

	if (pDoc == m_unk0x90) {
		m_unk0x90 = NULL;
	}
}

// FUNCTION: ROBLOX 0x0044d7d0
CIDEDocManager::CIDEDocManager(bool p_unk0x04)
{
	m_unk0x24 = new CRbxPlayDocTemplate(
		129,
		RUNTIME_CLASS(CEpikbloxDoc),
		RUNTIME_CLASS(CRbxChildFrame),
		p_unk0x04 ? RUNTIME_CLASS(CEpikbloxReportDocView) : RUNTIME_CLASS(CEpikbloxView)
	);
	AddDocTemplate(m_unk0x24);

	m_unk0x20 = new CRbxDocTemplate(
		185, RUNTIME_CLASS(CNullDoc), RUNTIME_CLASS(CChildFrame), RUNTIME_CLASS(CStudioStartView)
	);
	AddDocTemplate(m_unk0x20);

	m_unk0x28 =
		new CRbxDocTemplate(207, RUNTIME_CLASS(CScriptDoc), RUNTIME_CLASS(CMDIChildWnd), RUNTIME_CLASS(CScriptEditor));
	AddDocTemplate(m_unk0x28);

	m_unk0x2c =
		new CRbxDocTemplate(138, RUNTIME_CLASS(CNullDoc), RUNTIME_CLASS(CMDIChildWnd), RUNTIME_CLASS(CObjectBrowser));
	AddDocTemplate(m_unk0x2c);
}

static unsigned openTabCount()
{
	unsigned count=0;
	POSITION templates=theApp.GetFirstDocTemplatePosition();
	while (templates) {
		CDocTemplate* type=theApp.GetNextDocTemplate(templates);
		POSITION docs=type->GetFirstDocPosition();
		while (docs) {type->GetNextDoc(docs); ++count;}
	}
	return count;
}

CDocument* CRbxDocTemplate::OpenDocumentFile(LPCTSTR path,BOOL visible)
{
	if (openTabCount()>=10) {
		AfxMessageBox("All ten tabs are open. Close a tab to open another.");
		return NULL;
	}
	return CMultiDocTemplate::OpenDocumentFile(path,visible);
}

void CRbxPlayDocTemplate::SetDefaultTitle(CDocument* doc)
{
	CMultiDocTemplate::SetDefaultTitle(doc);
	doc->SetTitle(doc->GetTitle()+".epik");
}

CDocument* CRbxPlayDocTemplate::OpenDocumentFile(LPCTSTR path,BOOL visible)
{
	POSITION pos=GetFirstDocPosition();
	CDocument* previous=pos ? GetNextDoc(pos) : NULL;
	if (previous && !previous->SaveModified()) return NULL;
	if (!previous && openTabCount()>=10) {AfxMessageBox("Close a tab before opening a place.");return NULL;}
	CDocument* next=CMultiDocTemplate::OpenDocumentFile(path,visible);
	// The first view installs its camera and editor services during InitialUpdateFrame.
	// Establish the saved baseline after those automatic changes have finished.
	if (CEpikbloxDoc* place=DYNAMIC_DOWNCAST(CEpikbloxDoc,next)) {
		boost::shared_ptr<RBX::DataModel> model=place->FUN_00403290();
		RBX::DataModel::Lock lock(model);
		model->setDirty(false);
		place->SetModifiedFlag(FALSE);
	}
	if (next && previous && next!=previous) previous->OnCloseDocument();
	return next;
}

class PlaceFileDialog : public CFileDialog {
public:
	PlaceFileDialog(BOOL open,LPCTSTR initial,DWORD flags)
		: CFileDialog(open,"epik",initial,flags,open?
			"Epikblox and classic places (*.epik, *.rbxl, *.rblx)|*.epik;*.rbxl;*.rblx||":
			"Epikblox places (*.epik)|*.epik||"),isOpen(open) {}
protected:
	BOOL isOpen;
	virtual BOOL OnFileNameOK() {
		CString extension=PathFindExtension(GetPathName());
		if (extension.CompareNoCase(".epik") && !(isOpen && (!extension.CompareNoCase(".rbxl") || !extension.CompareNoCase(".rblx")))) {
			AfxMessageBox(isOpen ? "Choose an Epikblox or classic place." : "Use the .epik extension for this place.");
			return TRUE;
		}
		return CFileDialog::OnFileNameOK();
	}
};

// FUNCTION: ROBLOX 0x0044d9b0
BOOL CIDEDocManager::DoPromptFileName(
	CString& fileName, UINT nIDSTitle, DWORD lFlags, BOOL bOpenFileDialog, CDocTemplate* pTemplate
)
{
	if (pTemplate && pTemplate!=m_unk0x24) return CDocManager::DoPromptFileName(fileName,nIDSTitle,lFlags,bOpenFileDialog,pTemplate);
	if (!bOpenFileDialog && *PathFindExtension(fileName)) fileName=fileName.Left(int(PathFindExtension(fileName)-(LPCTSTR)fileName))+".epik";
	PlaceFileDialog dialog(bOpenFileDialog,fileName,lFlags | (bOpenFileDialog ? OFN_FILEMUSTEXIST : OFN_OVERWRITEPROMPT));
	if (dialog.DoModal()!=IDOK) return FALSE;
	fileName=dialog.GetPathName();
	return TRUE;
}

// FUNCTION: ROBLOX 0x0044dac0
BOOL CEpikbloxApp::FUN_0044dac0(bool p_unk0x04)
{
	if (m_pMainWnd != NULL) {
		if (!m_pMainWnd->IsWindowVisible()) {
			static_cast<CMainFrame*>(m_pMainWnd)->FUN_00432550(m_nCmdShow);
		}

		return m_pMainWnd->m_hWnd != NULL;
	}

	CMainFrame* frame = new CMainFrame;

	if (frame == NULL) {
		return FALSE;
	}

	if (!frame->LoadFrame(128)) {
		return FALSE;
	}

	if (p_unk0x04) {
		frame->FUN_00434b80();
	}
	else {
		frame->FUN_00435230(false);
	}

	frame->DragAcceptFiles();
	frame->FUN_00432550(m_nCmdShow);
	m_pMainWnd = frame;

	if (m_atomApp == 0 && m_atomSystemTopic == 0) {
		EnableShellOpen();
	}

	return TRUE;
}

// FUNCTION: ROBLOX 0x0044dc00
int CEpikbloxApp::DoMessageBox(LPCTSTR prompt,UINT type,UINT help)
{
	if(m_pMainWnd && ::IsWindow(m_pMainWnd->GetSafeHwnd())){
		CStringW text(prompt);
		int answer=ClassicDialogs::message(m_pMainWnd->GetSafeHwnd(),ClassicGame::playerMode()?L"EPIKBLOX Player":L"EPIKBLOX Studio",text,type);
		if(answer!=-1)return answer;
	}
	return CWinApp::DoMessageBox(prompt,type,help);
}

void CEpikbloxApp::OnAppAbout()
{
    CVersionInfo info;
    info.Load(AfxGetInstanceHandle());
    CString version=info.GetFileVersionAsString();
    version.Replace(", ", ".");version.Replace(",", ".");
    CStringW text;
    text.Format(L"EPIKBLOX Studio %ls\r\n\r\nClassic place editor for Windows\r\nOpenRBX physics and Luau scripting", (LPCWSTR)CStringW(version));
    ClassicDialogs::message(AfxGetMainWnd()->GetSafeHwnd(),L"About EPIKBLOX Studio",text,MB_OK);
}

// FUNCTION: ROBLOX 0x0044dc90
void CEpikbloxApp::FUN_0044dc90()
{
	ShellExecute(AfxGetMainWnd()->GetSafeHwnd(), "open", "https://epikblox-website.justusguy421.workers.dev/help", NULL, NULL, SW_SHOWNORMAL);
}

// FUNCTION: ROBLOX 0x0044e100 FOLDED
CFrameWnd* CRbxDocTemplate::CreateNewFrame(CDocument* pDoc, CFrameWnd* pOther)
{
	theApp.FUN_0044dac0(true);
	return CMultiDocTemplate::CreateNewFrame(pDoc, pOther);
}

// FUNCTION: ROBLOX 0x0044e100 FOLDED
CFrameWnd* CRbxPlayDocTemplate::CreateNewFrame(CDocument* pDoc, CFrameWnd* pOther)
{
	theApp.FUN_0044dac0(true);
	return CMultiDocTemplate::CreateNewFrame(pDoc, pOther);
}

// FUNCTION: ROBLOX 0x0044e180
static CEpikbloxDoc* activePlaceDocument()
{
	CMDIFrameWnd* frame = DYNAMIC_DOWNCAST(CMDIFrameWnd, AfxGetMainWnd());
	CMDIChildWnd* child = frame ? frame->MDIGetActive() : NULL;
	if (!child) return NULL;
	CDocument* active=child->GetActiveDocument();
	if (CEpikbloxDoc* place=DYNAMIC_DOWNCAST(CEpikbloxDoc,active)) return place;
	if (!DYNAMIC_DOWNCAST(CScriptDoc,active)) return NULL;
	POSITION templates=theApp.GetFirstDocTemplatePosition();
	while (templates) {
		CDocTemplate* type=theApp.GetNextDocTemplate(templates);
		POSITION pos=type->GetFirstDocPosition();
		while (pos) {
			CDocument* candidate=type->GetNextDoc(pos);
			if (CEpikbloxDoc* doc=DYNAMIC_DOWNCAST(CEpikbloxDoc,candidate)) return doc;
		}
	}
	return NULL;
}

BOOL CScriptDoc::OnCmdMsg(UINT id,int code,void* extra,AFX_CMDHANDLERINFO* handler)
{
	if (id==ID_FILE_SAVE || id==ID_FILE_SAVE_AS || id==4812 || id==32950) {
		if (CEpikbloxDoc* place=activePlaceDocument()) return static_cast<CDocument*>(place)->OnCmdMsg(id,code,extra,handler);
	}
	return CNullDoc::OnCmdMsg(id,code,extra,handler);
}

BOOL CEpikbloxApp::PreTranslateMessage(MSG* message)
{
	if (message->message == WM_KEYDOWN && message->wParam == VK_BACK &&
		!(GetKeyState(VK_CONTROL) & 0x8000) && !(GetKeyState(VK_MENU) & 0x8000)) {
		CEpikbloxDoc* doc = activePlaceDocument();
		HWND focused = GetFocus();
		char className[64] = "";
		GetClassName(focused, className, sizeof(className));
		CWnd* control = CWnd::FromHandlePermanent(focused);
		if (doc && ((control && dynamic_cast<CEpikbloxWnd*>(control)) || lstrcmpi(className, "SysTreeView32") == 0)) {
			AfxGetMainWnd()->SendMessage(WM_COMMAND, ID_EDIT_CLEAR);
			return TRUE;
		}
	}
	return CWinApp::PreTranslateMessage(message);
}

BOOL CEpikbloxApp::FUN_0044e180(std::string script)
{
	CEpikbloxDoc* place = activePlaceDocument();
	return place && place->FUN_00459950(script);
}

// FUNCTION: ROBLOX 0x0044e250
void CEpikbloxApp::FUN_0044e250()
{
    CDocTemplate* pages=static_cast<CIDEDocManager*>(m_pDocManager)->m_unk0x20;
    POSITION open=pages->GetFirstDocPosition();
    if(open){CDocument* doc=pages->GetNextDoc(open);POSITION pos=doc->GetFirstViewPosition();if(pos)doc->GetNextView(pos)->GetParentFrame()->ActivateFrame();return;}
    pages->OpenDocumentFile(NULL);
}

HRESULT CEpikbloxApp::createPlaceWindow(IWorkspace** workspace)
{
	CIDEDocManager* manager = dynamic_cast<CIDEDocManager*>(m_pDocManager);
	if (!manager) return E_UNEXPECTED;
	CEpikbloxDoc* doc = static_cast<CEpikbloxDoc*>(manager->m_unk0x24->OpenDocumentFile(NULL));
	if (!doc || !doc->getWorkspaceInterface()) return E_FAIL;
	return doc->getWorkspaceInterface()->QueryInterface(IID_IWorkspace, reinterpret_cast<void**>(workspace));
}

// FUNCTION: ROBLOX 0x0044e270
void CEpikbloxApp::FUN_0044e270()
{
	static_cast<CIDEDocManager*>(m_pDocManager)->m_unk0x2c->OpenDocumentFile(NULL);
}

// FUNCTION: ROBLOX 0x0044e290
void CEpikbloxApp::OnOpenCloud() { ClassicPlaces::open(); }
void CEpikbloxApp::OnChooseAvatar() { ClassicPlaces::welcome(); }

void CEpikbloxApp::FUN_0044e290()
{
	if (CEpikbloxDoc* place = activePlaceDocument())
		place->FUN_00459c80();
}

// FUNCTION: ROBLOX 0x0044ea70
BOOL CEpikbloxApp::FUN_0044ea70(std::string script)
{
	return !FUN_0044e180(script);
}

// FUNCTION: ROBLOX 0x0044eaf0
void CScriptDoc::FUN_0044eaf0(boost::shared_ptr<RBX::Script> script)
{
	m_unk0x54 = script;
	SetTitle(script->getName().c_str());
	UpdateAllViews(NULL, 1);
}

// FUNCTION: ROBLOX 0x0044ebb0
void FUN_0044ebb0(const std::exception& e)
{
	g_unk0x00954294.reset(new std::runtime_error(e.what()));
}

// FUNCTION: ROBLOX 0x0044ec70
void FUN_0044ec70()
{
	if (g_unk0x00954294) {
		std::runtime_error error(g_unk0x00954294->what());
		g_unk0x00954294.reset();
		throw error;
	}
}

// FUNCTION: ROBLOX 0x0044ed40
void CIDEDocManager::OnFileNew()
{
	g_unk0x00954294.reset();
	CDocument* document = m_unk0x24->OpenDocumentFile(NULL);
	try {
		FUN_0044ec70();
	}
	catch (std::exception& e) {
		FUN_0042b3c0(e);
		AfxMessageBox(AFX_IDP_FAILED_TO_CREATE_DOC);
		if (document) {
			document->OnCloseDocument();
		}
	}
}

// FUNCTION: ROBLOX 0x0044eee0
int CEpikbloxApp::ExitInstance()
{
	ep_discord_stop();
	RBX::StandardOut::singleton()->print(RBX::MESSAGE_INFO, "Epikblox ExitInstance");
	_AtlModule.RevokeClassObjects();
	int status=CWinApp::ExitInstance();
	return ClassicPlaces::terrainExitRequested()?ClassicPlaces::terrainExitCode:status;
}

// FUNCTION: ROBLOX 0x0044ef90
void CEpikbloxApp::FUN_0044ef90(boost::shared_ptr<RBX::Script> script)
{
	CDocTemplate* tabs=static_cast<CIDEDocManager*>(m_pDocManager)->m_unk0x28;
	POSITION pos=tabs->GetFirstDocPosition();
	while (pos) {
		CScriptDoc* doc=static_cast<CScriptDoc*>(tabs->GetNextDoc(pos));
		if (doc->script()==script.get()) {
			POSITION view=doc->GetFirstViewPosition();
			if (view) doc->GetNextView(view)->GetParentFrame()->ActivateFrame();
			return;
		}
	}
	CScriptDoc* doc=static_cast<CScriptDoc*>(tabs->OpenDocumentFile(NULL));
	if (doc) doc->FUN_0044eaf0(script);
}

void CEpikbloxApp::closeScriptTabs(RBX::DataModel* model)
{
	CIDEDocManager* manager=dynamic_cast<CIDEDocManager*>(m_pDocManager);
	if (!manager || !model) return;
	CDocTemplate* tabs=manager->m_unk0x28;
	POSITION pos=tabs->GetFirstDocPosition();
	while (pos) {
		CScriptDoc* doc=static_cast<CScriptDoc*>(tabs->GetNextDoc(pos));
		if (doc->script() && model->contains(doc->script())) doc->OnCloseDocument();
	}
}

static void registerPlaceFile()
{
	char executable[MAX_PATH];
	if (!GetModuleFileName(NULL,executable,MAX_PATH)) return;
	CString path=executable;
	CRegKey classes,extension,types,icon,open,progid;
	if (classes.Create(HKEY_CURRENT_USER,"Software\\Classes")!=ERROR_SUCCESS ||
		progid.Create(classes,"Epikblox.Place")!=ERROR_SUCCESS) return;
	progid.SetStringValue(NULL,"Epikblox place");
	if (icon.Create(progid,"DefaultIcon")==ERROR_SUCCESS) icon.SetStringValue(NULL,"\""+path+"\",0");
	if (open.Create(progid,"shell\\open\\command")==ERROR_SUCCESS) open.SetStringValue(NULL,"\""+path+"\" \"%1\"");
	if (extension.Create(classes,".epik")==ERROR_SUCCESS) {
		char current[260]; ULONG length=sizeof(current);
		if (extension.QueryStringValue(NULL,current,&length)!=ERROR_SUCCESS || !*current) extension.SetStringValue(NULL,"Epikblox.Place");
		if (types.Create(extension,"OpenWithProgids")==ERROR_SUCCESS) types.SetStringValue("Epikblox.Place","");
	}
	SHChangeNotify(SHCNE_ASSOCCHANGED,SHCNF_IDLIST,NULL,NULL);
}

// STUB: ROBLOX 0x004500e0
static void FUN_004500e0()
{
	STUB(0x4500e0);
}

// FUNCTION: ROBLOX 0x004506a0
CEpikbloxCommandLineInfo::CEpikbloxCommandLineInfo()
	: m_unk0x24(false), m_unk0x25(false), m_unk0x26(false), m_unk0x27(false)
{

}

// FUNCTION: ROBLOX 0x00450800
void FUN_00450800(CString p_unk0x04)
{
	g_unk0x00954290 = p_unk0x04;
}

// FUNCTION: ROBLOX 0x004508c0
CEpikbloxApp::CEpikbloxApp() : m_unk0xa4("Epikblox")
{
}

// FUNCTION: ROBLOX 0x00450940
CEpikbloxApp::~CEpikbloxApp()
{
}

// STUB: ROBLOX 0x004509e0
void CEpikbloxApp::FUN_004509e0()
{
	SetRegistryKey("Epikblox");
	LoadStdProfileSettings(6);

	CXTPPropExchangeXMLNode px(TRUE, NULL, "Settings");
	px.SetCompactMode(FALSE);

	CString moduleFileName;
	AfxGetModuleShortFileName(AfxGetApp()->m_hInstance, moduleFileName);
	CString path(static_cast<LPCTSTR>(moduleFileName));
	PathRemoveFileSpec(path.GetBuffer(path.GetLength()));
	path.ReleaseBuffer();
	px.LoadFromFile(path + "\\AppSettings.xml");

	BOOL silentCrashReport = TRUE;
	if (!PX_Bool(&px, "SilentCrashReport", silentCrashReport) || silentCrashReport) {
		silentCrashReport = FALSE;
		CRegKey key;
		if (key.Open(HKEY_CURRENT_USER, "Software\\Epikblox\\Epikblox", KEY_READ) == ERROR_SUCCESS) {
			DWORD value = 0;
			key.QueryDWORDValue("SilentCrashReport", value);
			silentCrashReport = value;
		}
	}
	EpikbloxCrashReporter::silent = silentCrashReport != FALSE;

	PX_String(&px, "BaseUrl", g_unk0x00954290);
	if (g_unk0x00954290.IsEmpty()) {
		CRegKey key;
		if (key.Open(HKEY_LOCAL_MACHINE, "Software\\Epikblox", KEY_READ) == ERROR_SUCCESS) {
			ULONG length = 1024;
			key.QueryStringValue("BaseUrl", g_unk0x00954290.GetBuffer(1024), &length);
			g_unk0x00954290.ReleaseBuffer();
		}
	}

	if (g_unk0x00954290.IsEmpty()) g_unk0x00954290 = "https://epikblox-website.justusguy421.workers.dev/";

	CString contentFolder;
	PX_String(&px, "ContentFolder", contentFolder);
	if (contentFolder.IsEmpty()) contentFolder = "Epikblox Assets";
	{
		CString assetFolder;
		PathCombine(assetFolder.GetBuffer(MAX_PATH), path, contentFolder);
		assetFolder.ReleaseBuffer();
		RBX::ContentProvider::singleton().setAssetFolder(assetFolder);
	}

	CRenderSettings::singleton();
	RBX::DebugSettings::singleton();
	RBX::GameSettings::singleton();
	RBX::GlobalSettings::singleton()->loadState();
	FUN_004500e0();
}

// STUB: ROBLOX 0x00450e30
static void FUN_00450e30()
{
	STUB(0x450e30);
}

// FUNCTION: ROBLOX 0x004510b0
void CEpikbloxApp::FUN_004510b0(CCmdUI* p_unk0x04)
{
	p_unk0x04->Enable(activePlaceDocument() != NULL);
}

// FUNCTION: ROBLOX 0x00451100
void CEpikbloxApp::FUN_00451100()
{
	if (CApp::FUN_00407300()) {
		switch (RBX::DebugSettings::singleton().getErrorReporting()) {
		case RBX::DebugSettings::Prompt: {
			CEpikbloxDHtmlDialog dialog(124, FUN_00407190() + "/Error/ReportDialog.aspx", NULL);
			dialog.DoModal();
			break;
		}
		case RBX::DebugSettings::Report:
			CApp::FUN_00407a40(FUN_00407190() + "/Error/Dmp.ashx");
			break;
		}
	}
}

// FUNCTION: ROBLOX 0x00451550
BOOL CEpikbloxApp::FUN_00451550(std::vector<std::string>::iterator begin, std::vector<std::string>::iterator end)
{
	return std::find_if(begin, end, std::bind1st(std::mem_fun(&CEpikbloxApp::FUN_0044ea70), this)) == end;
}

// FUNCTION: ROBLOX 0x00451710
void CEpikbloxCommandLineInfo::ParseParam(const TCHAR* pszParam, BOOL bFlag, BOOL bLast)
{
	if (m_unk0x24) {
		FUN_00450800(pszParam);
		m_unk0x24 = false;
		ParseLast(bLast);
	}
	else if (m_unk0x25) {
		m_unk0x28.push_back(pszParam);
		m_unk0x25 = false;
		ParseLast(bLast);
	}
	else {
		if (bFlag) {
			if (CString("No3D").CompareNoCase(pszParam) == 0) {
				m_unk0x27 = true;
				ParseLast(bLast);
				return;
			}
			if (CString("Browser").CompareNoCase(pszParam) == 0) {
				m_unk0x26 = true;
				ParseLast(bLast);
				return;
			}
			if (CString("BaseUrl").CompareNoCase(pszParam) == 0) {
				m_unk0x24 = true;
				ParseLast(bLast);
				return;
			}
			if (CString("Script").CompareNoCase(pszParam) == 0) {
				m_unk0x25 = true;
				ParseLast(bLast);
				return;
			}
		}
		CCommandLineInfo::ParseParam(pszParam, bFlag, bLast);
	}
}

// STUB: ROBLOX 0x004521d0
static void runUpdater()
{
	wchar_t module[MAX_PATH];if (!GetModuleFileNameW(NULL,module,MAX_PATH))return;
	PathRemoveFileSpecW(module);
	std::wstring dll=std::wstring(module)+L"\\EpikbloxUpdater.dll";
	HMODULE h=LoadLibraryW(dll.c_str());if(!h)return;
	typedef void (__cdecl *Check)(const wchar_t*);
	Check check=(Check)GetProcAddress(h,"EpikbloxCheckUpdates");
	if(check)check(module);
}

int runClassicRoom(const char* filename);

BOOL CEpikbloxApp::InitInstance()
{
	if(__argc==2 && !strcmp(__argv[1],"--crash-notice")){ClassicCrash::notice();return FALSE;}
	ClassicWindow::enableDpi();ClassicWindow::timing("start");
	if (__argc == 3 && strcmp(__argv[1], "--native-room") == 0) {
		if (!CWinApp::InitInstance() || !AfxOleInit()) return FALSE;
		try {
			char executable[MAX_PATH];
			GetModuleFileNameA(NULL, executable, MAX_PATH);
			PathRemoveFileSpecA(executable);
			std::string assets = std::string(executable) + "\\Epikblox Assets";
			RBX::ContentProvider::singleton().setAssetFolder(assets.c_str());
			ClassicPlaces::mountMedia();
			ExitProcess(runClassicRoom(__argv[2]));
		} catch (...) { ExitProcess(1); }
	}
	try {
		RBX::StandardOut::singleton()->print(RBX::MESSAGE_INFO, "Epikblox InitInstance");

		m_unk0x10c.reset(new ErrorUploader());

		InitCommonControls();

		if (!CWinApp::InitInstance()) {
			return FALSE;
		}

		{
			CVersionInfo versionInfo;
			CString fileName;
			AfxGetModuleShortFileName(m_hInstance, fileName);
			if (versionInfo.Load(fileName)) m_unk0xf0 = versionInfo.GetFileVersionAsString();
		}

		{
			DWORD crashReport = 1;
			CRegKey key;
			if (key.Open(HKEY_CURRENT_USER, "Software\\Epikblox\\Epikblox", KEY_READ) == ERROR_SUCCESS) {
				key.QueryDWORDValue("CrashReport", crashReport);
			}
			if (crashReport) {
				m_unk0xa4.WriteCrashDump();
			}
		}

		if (!AfxOleInit()) {
			AfxMessageBox(100);
			return FALSE;
		}

		FUN_0044d4a0();

		CEpikbloxCommandLineInfo cmdInfo;
		ParseCommandLine(cmdInfo);

		if (cmdInfo.m_nShellCommand == CCommandLineInfo::AppUnregister) {
			_AtlModule.UpdateRegistryAppId(FALSE);
			_AtlModule.UnregisterServer(TRUE);
		}
		else if (cmdInfo.m_nShellCommand == CCommandLineInfo::AppRegister) {
			_AtlModule.UpdateRegistryAppId(TRUE);
			_AtlModule.RegisterServer(TRUE);
		}
		else {
			if(ClassicGame::playerMode() && ClassicProtocol::forward(ClassicProtocol::argument()))return FALSE;
			ClassicProtocol::registerPlayer();
			runUpdater();
			RBX::Profiling::init(true);
			RBX::Reflection::Metadata::FUN_00447680();

			static RBX::FactoryRegistrator registrator;
			RBX::Network::API::init(m_unk0xf0.c_str());
			AfxEnableControlContainer();

			FUN_004509e0();
			ClassicOutfit::initialize();
			FUN_00450e30();

			if (CRenderSettings::singleton().FUN_0044d430() == CRenderSettings::c_graphicsModeUnk0x5) {
				cmdInfo.m_unk0x27 = true;
			}

			FUN_0041ac10();
			if (ClassicGame::playerMode()) return ClassicGame::start(this);

			if (cmdInfo.m_bRunEmbedded || cmdInfo.m_bRunAutomated) {
				m_pDocManager = new CIDEDocManager(cmdInfo.m_unk0x27);
				if (FAILED(AtlComModuleRegisterClassObjects(&_AtlComModule, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE))) {
					return FALSE;
				}
				return TRUE;
			}

			if (cmdInfo.m_unk0x26) {
				m_pDocManager = new CBrowserDocManager();
			}
			else {
				m_pDocManager = new CIDEDocManager(cmdInfo.m_unk0x27);
				if (!FUN_0044dac0(false)) {
					return FALSE;
				}
				if (FAILED(AtlComModuleRegisterClassObjects(&_AtlComModule, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE))) {
					return FALSE;
				}

				if (!ClassicPlaces::welcome()) return FALSE;
				ClassicPlaces::mountMedia();
				ep_discord_start_for_role(GetCurrentProcessId(),TRUE);
				ClassicPlaces::startConnection();
				registerPlaceFile();
				if (cmdInfo.m_nShellCommand == CCommandLineInfo::FileNew) {
					if (cmdInfo.m_unk0x28.size() > 0) {
						ProcessShellCommand(cmdInfo);
						return FUN_00451550(cmdInfo.m_unk0x28.begin(), cmdInfo.m_unk0x28.end());
					}
					FUN_0044e250();
					return TRUE;
				}

				if (cmdInfo.m_nShellCommand == CCommandLineInfo::FileOpen) {
					return ProcessShellCommand(cmdInfo) &&
						   FUN_00451550(cmdInfo.m_unk0x28.begin(), cmdInfo.m_unk0x28.end());
				}
			}

			return ProcessShellCommand(cmdInfo);
		}
	}
	catch (std::exception& e) {
		FUN_0042b3c0(e);
		AfxMessageBox(e.what(), MB_ICONERROR);
	}

	return FALSE;
}

// FUNCTION: ROBLOX 0x00452960
int CEpikbloxApp::Run()
{
	RBX::Security::Impersonator impersonate(RBX::Security::LocalGUI);
	return CWinApp::Run();
}

IMPLEMENT_XTP_CONTROL(CEpikbloxControlColorSelector, CXTPControl)

// GLOBAL: ROBLOX 0x00954298
static int g_unk0x00954298;

// GLOBAL: ROBLOX 0x0095429c
static std::vector<CEpikbloxControlColorSelector::CColorInfo> g_unk0x0095429c;

static COLORREF toColorRef(RBX::BrickColor color)
{
	return RGB(color.color3uint8().r, color.color3uint8().g, color.color3uint8().b);
}

// FUNCTION: ROBLOX 0x00452a00
BOOL CEpikbloxControlColorSelector::OnSetSelected(int bSelected)
{
	if (!bSelected) {
		m_unk0x16c = -1;
	}

	return CXTPControl::OnSetSelected(bSelected);
}

// FUNCTION: ROBLOX 0x00452a20
COLORREF CEpikbloxControlColorSelector::GetColor() const
{
	return m_unk0x178;
}

// FUNCTION: ROBLOX 0x00452a30
void CEpikbloxControlColorSelector::SetColor(COLORREF clr)
{
	m_unk0x178 = toColorRef(RBX::BrickColor::closest(G3D::Color3uint8(GetRValue(clr), GetGValue(clr), GetBValue(clr))));
	RedrawParent();
}

// FUNCTION: ROBLOX 0x00452b80
CSize CEpikbloxControlColorSelector::GetSize(CDC* pDC)
{
	return CSize(260, 132);
}

CRect CEpikbloxControlColorSelector::GetRect(int nIndex) const
{
	int x = nIndex % 8, y = nIndex / 8;

	return CRect(CPoint(2 + m_rcControl.left + x * 32, 2 + m_rcControl.top + y * 32), CSize(32, 32));
}

// FUNCTION: ROBLOX 0x00452ba0
int CEpikbloxControlColorSelector::HitTest(CPoint point) const
{
	int nCount = g_unk0x0095429c.size();

	if (!m_rcControl.PtInRect(point)) {
		return -1;
	}

	for (int i = 0; i < nCount; i++) {
		if (GetRect(i).PtInRect(point)) {
			return i;
		}
	}

	return -1;
}

// FUNCTION: ROBLOX 0x00452c80
void CEpikbloxControlColorSelector::Draw(CDC* pDC)
{
	int nCount = g_unk0x0095429c.size();

	for (int i = 0; i < nCount; i++) {
		CRect rcButton = GetRect(i);

		if (i == m_unk0x16c || g_unk0x0095429c[i].clrButton == m_unk0x178) {
			BOOL bPressed = GetPressed() && i == m_unk0x16c;
			GetPaintManager()->DrawRectangle(
				pDC,
				rcButton,
				i == m_unk0x16c,
				bPressed,
				GetEnabled(),
				g_unk0x0095429c[i].clrButton == m_unk0x178,
				FALSE,
				xtpBarTypeNormal,
				xtpBarPopup
			);
		}

		rcButton.DeflateRect(3, 3);
		if (GetEnabled()) {
			pDC->FillSolidRect(rcButton, g_unk0x0095429c[i].clrButton);
		}

		pDC->Draw3dRect(rcButton, GetXtremeColor(COLOR_3DSHADOW), GetXtremeColor(COLOR_3DSHADOW));
	}
}

// FUNCTION: ROBLOX 0x00452ef0
void CEpikbloxControlColorSelector::OnMouseMove(CPoint point)
{
	int nHit = HitTest(point);
	if (nHit != -1) {
		m_unk0x16c = nHit;
		RedrawParent();
	}
}

// FUNCTION: ROBLOX 0x00452f20
void CEpikbloxControlColorSelector::OnExecute()
{
	if (m_unk0x170 != -1) {
		m_unk0x178 = g_unk0x0095429c[m_unk0x170].clrButton;
		m_unk0x174 = true;
	}

	CXTPControl::OnExecute();
}

// FUNCTION: ROBLOX 0x00452f80
void CEpikbloxControlColorSelector::OnClick(BOOL bKeyboard, CPoint pt)
{
	if (!GetEnabled()) {
		return;
	}

	int nHit = HitTest(pt);
	if (nHit == -1) {
		return;
	}

	m_unk0x170 = nHit;

	if (!bKeyboard) {
		ClickToolBarButton();
	}
	else {
		OnExecute();
	}

	m_unk0x170 = -1;
}

void CEpikbloxControlColorSelector::OnLButtonUp(CPoint point)
{
	if (GetEnabled() && m_pParent->GetPosition() == xtpBarPopup) {
		OnClick(TRUE, point);
	}
}

// FUNCTION: ROBLOX 0x00453780
static void FUN_00453780(RBX::BrickColor color)
{
	CEpikbloxControlColorSelector::CColorInfo info(toColorRef(color), g_unk0x00954298++);
	info.strTip = color.name().c_str();
	g_unk0x0095429c.push_back(info);
}

// FUNCTION: ROBLOX 0x00453860
CEpikbloxControlColorSelector::CEpikbloxControlColorSelector() : m_unk0x174(false)
{
	if (g_unk0x0095429c.empty()) {
		std::for_each(RBX::BrickColor::colorPalette().begin(), RBX::BrickColor::colorPalette().end(), FUN_00453780);
	}

	m_unk0x16c = -1;
	m_unk0x178 = (COLORREF) -1;
	SetFlags(xtpFlagNoMovable);
	m_unk0x170 = -1;
}

IMPLEMENT_DYNAMIC(CEpikbloxDHtmlDialog, CDHtmlDialog)

BEGIN_EVENTSINK_MAP(CEpikbloxDHtmlDialog, CDHtmlDialog)
ON_EVENT(
	CEpikbloxDHtmlDialog,
	AFX_IDC_BROWSER,
	DISPID_BEFORENAVIGATE2,
	OnBeforeNavigate2,
	VTS_DISPATCH VTS_PVARIANT VTS_PVARIANT VTS_PVARIANT VTS_PVARIANT VTS_PVARIANT VTS_PBOOL
)
ON_EVENT(CEpikbloxDHtmlDialog, AFX_IDC_BROWSER, DISPID_WINDOWCLOSING, OnWindowClosing, VTS_BOOL VTS_PBOOL)
END_EVENTSINK_MAP()

// FUNCTION: ROBLOX 0x00453aa0
CEpikbloxDHtmlDialog::CEpikbloxDHtmlDialog(UINT nIDTemplate, const char* url, CWnd* pParentWnd)
	: CDHtmlDialog(nIDTemplate, 114, pParentWnd), m_unk0x114(url)
{
	m_bUseHtmlTitle = TRUE;
	SetHostFlags(m_dwHostFlags | 0x1844013);
}

// FUNCTION: ROBLOX 0x00453b40
CEpikbloxDHtmlDialog::CEpikbloxDHtmlDialog(UINT nIDTemplate, UINT nHtmlResID, CWnd* pParentWnd)
	: CDHtmlDialog(nIDTemplate, nHtmlResID, pParentWnd)
{
	m_bUseHtmlTitle = TRUE;
	SetHostFlags(m_dwHostFlags | 0x1844013);
}

// FUNCTION: ROBLOX 0x00453be0
BOOL CEpikbloxDHtmlDialog::OnInitDialog()
{
	CDHtmlDialog::OnInitDialog();

	if (!m_unk0x114.empty()) {
		Navigate(m_unk0x114.c_str());
		return FALSE;
	}

	return TRUE;
}

// FUNCTION: ROBLOX 0x00453c20
void CEpikbloxDHtmlDialog::OnBeforeNavigate2(
	LPDISPATCH pDisp,
	VARIANT* url,
	VARIANT* flags,
	VARIANT* targetFrameName,
	VARIANT* postData,
	VARIANT* headers,
	BOOL* cancel
)
{
	CString strUrl(V_BSTR(url));
	if (FUN_0041e610(strUrl)) {
		*cancel = TRUE;
	}
	else {
		OnBeforeNavigate(pDisp, strUrl);
	}
}

// FUNCTION: ROBLOX 0x00453ce0
void CEpikbloxDHtmlDialog::OnWindowClosing(BOOL isChildWindow, BOOL* cancel)
{
	*cancel = -1;

	CString result;
	DDX_DHtml_ElementText(_T("DialogResult"), DISPID_A_VALUE, result, TRUE);

	if (result == "") {
		OnCancel();
	}
	else {
		EndDialog(atoi(result));
	}
}

// FUNCTION: ROBLOX 0x00453eb0 FOLDED
void CEpikbloxApp::FUN_00453eb0(CCmdUI* p_unk0x04)
{
	p_unk0x04->Enable(TRUE);
}

CEpikbloxApp theApp;
