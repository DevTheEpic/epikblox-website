#include "ClassicGame.h"
#include "StudioEdit.h"
#include "EpikbloxDoc.h"
#include "ClassicPlaces.h"
#include "Epikblox.h"
#include "v8datamodel/PartInstance.h"

#include "InstanceExplorer.h"
#include "ActiveDocView.h"
#include "EpikbloxView.h"
#include "v8datamodel/Backpack.h"
#include "LogManager.h"
#include "MainFrm.h"
#include "network/Players.h"
#include "script/ScriptContext.h"
#include "util/ContentProvider.h"
#include "util/RunStateOwner.h"
#include "util/StandardOut.h"
#include "v8datamodel/Selection.h"
#include "v8datamodel/TimeState.h"
#include "v8xml/SerializerV2.h"
#include "v8xml/XmlSerializer.h"
#include <set>

#include <boost/iostreams/copy.hpp>
#include <shlobj.h>
#include <shlwapi.h>
#include <sstream>

IMPLEMENT_DYNCREATE(CEpikbloxDoc, CDocument)

namespace {
typedef std::vector<boost::shared_ptr<RBX::Instance> > Instances;

class OpenEditorClipboard : private boost::noncopyable
{
public:
	OpenEditorClipboard() {
		if (!OpenClipboard(AfxGetMainWnd()->GetSafeHwnd())) throw std::runtime_error("The clipboard is busy");
	}
	~OpenEditorClipboard() { CloseClipboard(); }
};

UINT editorClipboardFormat()
{
	static UINT format = RegisterClipboardFormat("Epikblox Studio Selection");
	return format;
}

void checkArchivable(RBX::Instance* object)
{
	if (!RBX::Instance::propArchivable.getValue(object)) throw std::runtime_error("The selection contains an object that cannot be copied");
	for (unsigned i = 0; i < object->numChildren(); ++i) checkArchivable(object->getChild(i));
}

void copySelection(RBX::DataModel* model)
{
	RBX::Selection* selected = model->create<RBX::Selection>();
	std::set<RBX::Instance*> selectedSet;
	for (Instances::const_iterator it = selected->begin(); it != selected->end(); ++it)
		selectedSet.insert(it->get());
	std::auto_ptr<XmlElement> root(SerializerV2::newRootElement());
	for (Instances::const_iterator it = selected->begin(); it != selected->end(); ++it) {
		RBX::Instance* item = it->get();
		RBX::Instance* parent = item->getParent();
		while (parent && !selectedSet.count(parent)) parent = parent->getParent();
		if (parent) continue;
		checkArchivable(item);
		if (dynamic_cast<RBX::Service*>(item))
			throw std::runtime_error("The selection includes an object that cannot be copied");
		RBX::FUN_00597490(root.get(), *it);
	}
	if (!root->findFirstChildByTag(tag_Item)) throw std::runtime_error("Select an object to copy");
	std::ostringstream stream;
	TextXmlWriterWithEmbeddedContent writer(stream);
	writer.serialize(root.get());
	if (!stream) throw std::runtime_error("Cannot serialize the selection");
	std::string text = stream.str();
	UINT format = editorClipboardFormat();
	if (!format) throw std::runtime_error("Cannot register the Studio clipboard format");
	OpenEditorClipboard clipboard;
	HGLOBAL memory = GlobalAlloc(GMEM_MOVEABLE, text.size() + 1);
	if (!memory) throw std::bad_alloc();
	void* data = GlobalLock(memory);
	if (data) {
		memcpy(data, text.c_str(), text.size()+1);
		GlobalUnlock(memory);
		if (EmptyClipboard() && SetClipboardData(format, memory)) return;
	}
	GlobalFree(memory);
	throw std::runtime_error("Cannot copy the selection to the clipboard");
}

std::string readSelection()
{
	OpenEditorClipboard clipboard;
	HGLOBAL h = GetClipboardData(editorClipboardFormat());
	const char* bytes = h ? static_cast<const char*>(GlobalLock(h)) : NULL;
	if (!bytes) throw std::runtime_error("Cannot read the Studio clipboard");
	struct Unlock { HGLOBAL handle; ~Unlock() { GlobalUnlock(handle); } } unlock = { h };
	const char* end = static_cast<const char*>(memchr(bytes, 0, GlobalSize(h)));
	if (!end) throw std::runtime_error("Invalid Studio clipboard data");
	return std::string(bytes, end);
}
void gatherParts(RBX::Instance* root,std::vector<RBX::PartInstance*>& parts)
{
	if (RBX::PartInstance* p=dynamic_cast<RBX::PartInstance*>(root)) parts.push_back(p);
	for (unsigned n=0;n<root->numChildren();++n) gatherParts(root->getChild(n),parts);
}

// Raise the whole pasted group to the first clear layer. Preserve rotations and relative spacing.
void placePaste(const Instances& objects,RBX::Workspace* world)
{
	std::vector<RBX::PartInstance*> copies,scene;
	for (size_t i=0;i<objects.size();++i) gatherParts(objects[i].get(),copies);
	if (copies.empty()) return;
	gatherParts(world,scene);
	std::vector<std::pair<float,float> > blocked;
	for (size_t i=0;i<copies.size();++i) {
		RBX::Extents a=copies[i]->getExtentsWorld();
		for (size_t j=0;j<scene.size();++j) {
			RBX::Extents b=scene[j]->getExtentsWorld();
			if (a.min().x>=b.max().x-.001f || a.max().x<=b.min().x+.001f || a.min().z>=b.max().z-.001f || a.max().z<=b.min().z+.001f) continue;
			blocked.push_back(std::make_pair(b.min().y-a.max().y,b.max().y-a.min().y));
		}
	}
	std::sort(blocked.begin(),blocked.end());
	float offset=0;
	for (size_t i=0;i<blocked.size();++i) {
		if (blocked[i].first>=offset-.001f) break;
		offset=std::max(offset,blocked[i].second);
	}
	if (offset>0) for (size_t i=0;i<copies.size();++i) {
		G3D::CoordinateFrame frame=copies[i]->getCoordinateFrame();
		frame.translation.y+=offset;
		copies[i]->setCoordinateFrame(frame);
	}
}
} // namespace

void CutVerb::doIt(RBX::IDataState* dataState)
{
	copySelection(dataModel);
	RBX::DeleteBase::doIt(dataState);
}

bool PasteVerb::canPasteIn(RBX::Instance* parent) const
{
	return m_unk0x0c && parent && parent->getRootAncestor()==m_unk0x0c &&
		IsClipboardFormatAvailable(editorClipboardFormat());
}

bool PasteVerb::isEnabled() const
{
	if (!m_unk0x0c) return false;
	if (!m_unk0x10) return canPasteIn(m_unk0x0c->getWorkspace());
	RBX::Selection* selected=m_unk0x0c->create<RBX::Selection>();
	return selected->size()==1 && canPasteIn(selected->front().get());
}

void PasteVerb::doIt(RBX::IDataState*)
{
	if (!isEnabled()) return;
	pasteIn(m_unk0x10 ? m_unk0x0c->create<RBX::Selection>()->front().get() : m_unk0x0c->getWorkspace());
}

void PasteVerb::pasteIn(RBX::Instance* parent)
{
	if (!canPasteIn(parent)) return;
	std::istringstream input(readSelection());
	TextXmlParser parser(input.rdbuf());
	std::auto_ptr<XmlElement> root = parser.parse();
	Instances objects;
	SerializerV2().loadInstances(root.get(), objects);
	if (objects.empty()) throw std::runtime_error("No objects found in the clipboard");
	RBX::Selection* selection = m_unk0x0c->create<RBX::Selection>();
	for (size_t i = 0; i < objects.size(); ++i)
		if (!objects[i]->canSetParent(parent)) throw std::runtime_error("Cannot paste "+objects[i]->getClassName().toString()+" inside "+parent->getClassName().toString()+". Choose a compatible parent in Explorer.");
	if (parent==m_unk0x0c->getWorkspace() || m_unk0x0c->getWorkspace()->contains(parent)) placePaste(objects,m_unk0x0c->getWorkspace());
	std::auto_ptr<RBX::UndoState> before(new RBX::UndoState);
	std::auto_ptr<RBX::RedoState> after(new RBX::RedoState);
	for (size_t i=0; i<objects.size(); ++i) before->addParentProperty(*objects[i]);
	try {
		for (size_t i = 0; i < objects.size(); ++i) objects[i]->setParent(parent);
	} catch (...) {
		for (size_t i = 0; i < objects.size(); ++i) objects[i]->setParent(NULL);
		throw;
	}
	for (size_t i=0; i<objects.size(); ++i) after->addParentProperty(*objects[i]);
	m_unk0x0c->pushState("Paste", before.release(), after.release());
	if (!m_unk0x10) selection->setSelection(objects.begin(), objects.end());
	m_unk0x0c->setDirty(true);
}

void CopyVerb::doIt(RBX::IDataState*)
{
	copySelection(dataModel);
}

// FUNCTION: ROBLOX 0x00454390
void ReportAbuseVerb::doIt(RBX::IDataState* dataState)
{
	AfxGetApp()->m_pMainWnd->PostMessage(WM_COMMAND, 0x8100);
}

// FUNCTION: ROBLOX 0x004543c0
void ExitCommand::doIt(RBX::IDataState* dataState)
{
	CMainFrame* mainFrame = static_cast<CMainFrame*>(AfxGetApp()->m_pMainWnd);

	if (mainFrame->m_unk0xec) {
		mainFrame->PostMessage(WM_CLOSE);
		return;
	}

	POSITION pos = m_unk0x0c->GetFirstViewPosition();
	if (pos) {
		m_unk0x0c->GetNextView(pos)->PostMessage(WM_COMMAND, ID_FILE_CLOSE);
	}
}

// FUNCTION: ROBLOX 0x004558a0
RBX::VerbContainer* CEpikbloxDoc::FUN_004558a0()
{
	return FUN_00403290()->getWorkspace();
}

CEpikbloxDoc::~CEpikbloxDoc()
{
	DeleteContents();
}

void CEpikbloxDoc::DeleteContents()
{
    if(playWorld){theApp.closeScriptTabs(playWorld->FUN_0046edc0().get());playWorld.Release();}
	if (m_unk0x78) theApp.closeScriptTabs(FUN_00403290().get());
	m_unk0x58.clear();
	for (size_t i = 0; i < m_unk0x64.size(); ++i) delete m_unk0x64[i];
	m_unk0x64.clear();
	m_unk0x74.reset();
	m_unk0x60.reset();
	if (m_unk0x78) {
		m_unk0x78->Release();
		m_unk0x78 = NULL;
	}
	CDocument::DeleteContents();
}

BOOL CEpikbloxDoc::IsModified()
{
	return CDocument::IsModified() || (m_unk0x78 && m_unk0x78->FUN_0046edc0()->isDirty());
}

BOOL CEpikbloxDoc::DoSave(LPCTSTR path, BOOL replace)
{
	if (path && lstrcmpi(PathFindExtension(path),".epik"))
		path=NULL;
	return CDocument::DoSave(path,replace);
}

BOOL CEpikbloxDoc::OnSaveDocument(LPCTSTR path)
{
	if (!m_unk0x78 || FAILED(m_unk0x78->SaveToFile(CComBSTR(path)))) {
		ReportSaveLoadException(path, NULL, TRUE, AFX_IDP_FAILED_TO_SAVE_DOC);
		return FALSE;
	}
	m_unk0x78->FUN_0046edc0()->setDirty(false);
	SetModifiedFlag(FALSE);
	return TRUE;
}

// FUNCTION: ROBLOX 0x00455ff0
void CEpikbloxDoc::FUN_00455ff0(CCmdUI* pCmdUI)
{
	if (FUN_00403290()) {
		char text[32];
		{
			RBX::DataModel::Lock lock(m_unk0x78->FUN_0046edc0());
			sprintf(text, "t %.4g", FUN_00403290()->getSimTime());
		}
		pCmdUI->SetText(text);
	}
}

// STUB: ROBLOX 0x00456c00
void CEpikbloxDoc::FUN_00456c00(int id, RBX::Verb* verb)
{
	const RBX::Name* name = verb ? &verb->getName() : &RBX::Name::getNullName();
	m_unk0x58[id] = name;
}

// STUB: ROBLOX 0x00456c50
void CEpikbloxDoc::FUN_00456c50(int id, RBX::Verb* verb)
{
	const RBX::Name* name;
	if (verb) {
		m_unk0x64.push_back(verb);
		name = &verb->getName();
	}
	else {
		name = &RBX::Name::getNullName();
	}
	m_unk0x58[id] = name;
}

// FUNCTION: ROBLOX 0x00456cb0
CEpikbloxDoc::CEpikbloxDoc() : m_unk0x78(NULL)
{
}

// STUB: ROBLOX 0x00456d30
void CEpikbloxDoc::FUN_00456d30()
{
	if (!m_unk0x78) {
		if (FAILED(CComObject<CWorkspace>::CreateInstance(&m_unk0x78)))
			throw std::runtime_error("Unable to create a workspace");
		m_unk0x78->AddRef();
	}

	boost::shared_ptr<RBX::DataModel> dataModel = m_unk0x78->FUN_0046edc0();
	RBX::DataModel::Lock lock(dataModel);
	dataModel->ensurePlaceServices(true);

	dataModel->setName((LPCTSTR) GetTitle());

	m_unk0x74.reset(new RBX::Unknown005d2700(dataModel.get()));

	FUN_00456c00(ID_EDIT_UNDO, &m_unk0x74->m_unk0x120);
	FUN_00456c00(ID_EDIT_REDO, &m_unk0x74->m_unk0x130);


	m_unk0x64.push_back(new ReportAbuseVerb(dataModel.get(), this));
	m_unk0x64.push_back(new ExitCommand(dataModel.get(), this));
	m_unk0x64.push_back(new RBX::FixedCameraCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraPanLeftCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraPanRightCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraTiltUpCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraTiltDownCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraZoomInCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraZoomOutCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraCenterCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraZoomExtentsCommand(m_unk0x78->FUN_0046edf0()));
	m_unk0x64.push_back(new RBX::CameraModelViewCommand(m_unk0x78->FUN_0046edf0()));

	FUN_00456c00(0xe120, &m_unk0x74->m_unk0x28);
	FUN_00456c00(0xe12a, &m_unk0x74->m_unk0x50);
	FUN_00456c00(0x8005, &m_unk0x74->m_unk0xfc);
	FUN_00456c00(0x8011, &m_unk0x74->m_unk0x26c);
	FUN_00456c00(0x8010, &m_unk0x74->m_unk0x248);
	FUN_00456c00(0x80d8, &m_unk0x74->m_unk0x43c);
	FUN_00456c00(0x80d4, &m_unk0x74->m_unk0x420);
	FUN_00456c00(0x80d5, &m_unk0x74->m_unk0x42c);
	m_unk0x58[0x8039] = &RBX::Name::lookup("Group");
	m_unk0x58[0x803a] = &RBX::Name::lookup("UnGroup");
	m_unk0x58[0x8061] = &RBX::Name::lookup("WeldSelection");
	m_unk0x58[0x80a5] = &RBX::Name::lookup("SnapSelection");
	m_unk0x58[0x8043] = &RBX::Name::lookup("SelectionRotate");
	m_unk0x58[0x8044] = &RBX::Name::lookup("SelectionTilt");
	m_unk0x58[0x8057] = &RBX::Name::lookup("SelectionUpBrick");
	m_unk0x58[0x8059] = &RBX::Name::lookup("SelectionUpPlate");
	m_unk0x58[0x8058] = &RBX::Name::lookup("SelectionDown");
	FUN_00456c00(0x80aa, &m_unk0x74->m_unk0x59c);
	FUN_00456c00(0x80ab, &m_unk0x74->m_unk0x5b8);
	FUN_00456c50(0xe123, new CutVerb(dataModel.get()));
	FUN_00456c50(0xe122, new CopyVerb(dataModel.get()));
	FUN_00456c50(0xe125, new PasteVerb(dataModel.get(), false));
	FUN_00456c50(0x80f7, new PasteVerb(dataModel.get(), true));
	FUN_00456c50(0x8062, new InsertDecal(dataModel.get(), "InsertDecal"));
	FUN_00456c50(0x80ee, new InsertTexture(dataModel.get()));
	FUN_00456c50(0x807f, new InsertObject(dataModel.get()));
	FUN_00456c00(0x800d, &m_unk0x74->m_unk0x38c);
	FUN_00456c00(0x800e, &m_unk0x74->m_unk0x39c);
	m_unk0x58[0x8040] = &RBX::Name::lookup("FillTool");
	m_unk0x58[0x8041] = &RBX::Name::lookup("DropperTool");
	FUN_00456c00(0x8063, &m_unk0x74->m_unk0x44c);
	FUN_00456c00(0x8065, &m_unk0x74->m_unk0x468);
	FUN_00456c00(0x8067, &m_unk0x74->m_unk0x484);
	FUN_00456c00(0x8073, &m_unk0x74->m_unk0x5f0);
	FUN_00456c00(0x8074, &m_unk0x74->m_unk0x5d4);
	FUN_00456c00(0x8077, &m_unk0x74->m_unk0x4bc);
	FUN_00456c00(0x8078, &m_unk0x74->m_unk0x4a0);
	FUN_00456c00(0x8079, &m_unk0x74->m_unk0x4d8);
	FUN_00456c00(0x80a7, &m_unk0x74->m_unk0x4f4);
	FUN_00456c00(0x80a8, &m_unk0x74->m_unk0x510);
	FUN_00456c00(0x807b, &m_unk0x74->m_unk0x548);
	FUN_00456c00(0x807c, &m_unk0x74->m_unk0x52c);
}

// STUB: ROBLOX 0x00457910
BOOL CEpikbloxDoc::OnOpenDocument(LPCTSTR lpszPathName)
{
	char cachePath[MAX_PATH];
	if (SHGetFolderPath(NULL, CSIDL_INTERNET_CACHE, NULL, 0, cachePath) == S_OK) {
		CString relativePath;
		BOOL relative =
			PathRelativePathTo(relativePath.GetBuffer(MAX_PATH), cachePath, FILE_ATTRIBUTE_DIRECTORY, lpszPathName, 0);
		relativePath.ReleaseBuffer();

		if (relative && relativePath.Left(2).Compare(".\\") == 0) {
			return FALSE;
		}
	}

	struct TemporaryPlace { CString name; ~TemporaryPlace(){if (!name.IsEmpty()) DeleteFile(name);} } imported;
	try {
		imported.name=ClassicPlaces::importPlace(lpszPathName);
		LPCTSTR source=imported.name.IsEmpty()?lpszPathName:(LPCTSTR)imported.name;
		std::auto_ptr<std::istream> stream =
			RBX::ContentProvider::singleton().getContent(RBX::ContentId::fromFile(source));
		if (!stream.get() || !*stream) throw std::runtime_error("Cannot read place file");
		CComObject<CWorkspace>* raw = NULL;
		if (FAILED(CComObject<CWorkspace>::CreateInstance(&raw)))
			throw std::runtime_error("Unable to create a workspace");
		CComPtr<CComObject<CWorkspace> > candidate(raw);
		candidate->FUN_0046ef00(*stream);
		DeleteContents();
		m_unk0x78 = candidate.Detach();
		CString metadata = CString(lpszPathName)+".cloud.json";
		cloudState = ClassicPlaces::isWorkingCopy(lpszPathName) && GetFileAttributes(metadata)!=INVALID_FILE_ATTRIBUTES ? metadata : CString();
		FUN_00456d30();
		m_unk0x78->FUN_0046edc0()->setDirty(false);
		SetModifiedFlag(FALSE);
	}
	catch (const ClassicPlaces::TerrainPlace&) { return FALSE; }
	catch (std::exception& e) {
		FUN_0042b3c0(e);
		AfxMessageBox(e.what(),MB_ICONEXCLAMATION);
		return FALSE;
	}

	return TRUE;
}

// FUNCTION: ROBLOX 0x00457e30
BOOL CEpikbloxDoc::OnNewDocument()
{
	if (!CDocument::OnNewDocument()) {
		return FALSE;
	}

	try {
		FUN_00456d30();
		std::auto_ptr<std::istream> starter = RBX::ContentProvider::singleton().getContent(
			RBX::ContentId::fromAssets("places/EmptyPlace.rbxl"));
		if (!starter.get() || !*starter) throw std::runtime_error("Cannot open the starter place");
		m_unk0x78->FUN_0046ef00(*starter);
		m_unk0x78->FUN_0046edc0()->setDirty(false);
	}
	catch (std::exception& e) {
		FUN_0042b3c0(e);
		AfxMessageBox("An error occurred while creating the document", MB_ICONEXCLAMATION);
		return FALSE;
	}

	SetModifiedFlag(FALSE);
	return TRUE;
}

// FUNCTION: ROBLOX 0x00458620
bool ReportAbuseVerb::isEnabled() const
{
	RBX::DataModel::Lock lock(m_unk0x0c->FUN_00403290());
	return m_unk0x0c->FUN_00403290()->create<RBX::Network::Players>()->canReportAbuse();
}

// FUNCTION: ROBLOX 0x00453eb0 FOLDED
void CEpikbloxDoc::FUN_00453eb0(CCmdUI* pCmdUI)
{
	pCmdUI->Enable(TRUE);
}

// STUB: ROBLOX 0x004588a0
void CEpikbloxDoc::FUN_004588a0(NMHDR* pNMHDR, LRESULT* pResult)
{
	CXTPControlComboBox* pControl = (CXTPControlComboBox*) ((NMXTPCONTROL*) pNMHDR)->pControl;
	if (pControl->GetType() == xtpControlComboBox) {
		std::string text(pControl->GetEditText());

		try {
			if (pControl->FindStringExact(-1, text.c_str()) == -1) {
				pControl->InsertString(0, text.c_str());
				if (pControl->GetCount() > 10) {
					pControl->DeleteItem(pControl->GetCount() - 1);
				}
			}

			pControl->SetEnabled(FALSE);
			RBX::StandardOut::singleton()->print(RBX::MESSAGE_OUTPUT, "> %s", text.c_str());

			if (RBX::ContentProvider::isHttpUrl(text)) {
				std::auto_ptr<std::istream> stream = RBX::ContentProvider::singleton().getContent(RBX::ContentId(text));
				if (!stream.get() || !*stream) throw std::runtime_error("Cannot read the script");
				std::ostringstream script;
				boost::iostreams::copy(*stream, script, 0x1000);
				text = script.str();
			}

			RBX::DataModel::Lock lock(FUN_00403290());
			m_unk0x78->FUN_0046edc0()->create<RBX::ScriptContext>()->executeInNewThread(
				RBX::Security::CmdLine, text.c_str(), "Cmd"
			);
		}
		catch (const std::exception& e) {
			RBX::StandardOut::singleton()->print(RBX::MESSAGE_WARNING, "%s", e.what());
		}

		pControl->SetEnabled(TRUE);
		pControl->GetEditCtrl()->SetSel(0, -1);
		pControl->GetEditCtrl()->SetFocus();
		*pResult = 1;
	}
}

// STUB: ROBLOX 0x004590a0
void CEpikbloxDoc::FUN_004590a0(CCmdUI* pCmdUI)
{
	if (FUN_00403290()) {
		RBX::DataModel::Lock lock(m_unk0x78->FUN_0046edc0());
		if (FUN_00403290()->create<RBX::RunService>()->getRunState() == RBX::RS_RUNNING) {
			char text[32];
			sprintf(text, "%.3gfps", FUN_00403290()->timeState->simulationStopwatch.smoothFPS());
			pCmdUI->SetText(text);
		}
		else {
			pCmdUI->SetText("");
		}
	}
}

// STUB: ROBLOX 0x00459950
static bool isClassicPlayBootstrap(const CString& source)
{
    const char* tokens[]={"game",".","Players",":","createLocalPlayer","(","0",")",";","game",".","Players",".","LocalPlayer",":","LoadCharacter","(",")",";","game",":","service","(","RunService",")",":","run","(",")",";"};
    const char* p=source;
    for(size_t i=0;i<sizeof(tokens)/sizeof(tokens[0]);++i){
        while(*p && isspace((unsigned char)*p))++p;
        const char* t=tokens[i];
        if(!strcmp(t,";")){if(*p==';')++p;continue;}
        if(!strcmp(t,"RunService")){
            char quote=*p;if(quote!='\'' && quote!='"')return false;
            ++p;if(strncmp(p,t,10) || p[10]!=quote)return false;p+=11;continue;
        }
        size_t n=strlen(t);if(strncmp(p,t,n))return false;p+=n;
    }
    while(*p && isspace((unsigned char)*p))++p;
    return !*p;
}
BOOL CEpikbloxDoc::FUN_00459950(std::string fileName)
{
	if (RBX::ContentProvider::isHttpUrl(fileName.c_str())) {
		fileName = RBX::ContentProvider::singleton().getFile(RBX::ContentId(fileName.c_str()));
	}

	CString script;
	{
		CFile file(fileName.c_str(), CFile::modeRead);
		char buffer[0x1000];
		UINT count;
		do {
			count = file.Read(buffer, sizeof(buffer) - 1);
			buffer[count] = 0;
			script += buffer;
		} while (count != 0);
	}

	std::vector<RBX::Reflection::Value> arguments;
	try {
        if(isClassicPlayBootstrap(script)){startTest();return TRUE;}
        boost::shared_ptr<RBX::DataModel> target=displayWorkspace()->FUN_0046edc0();
        RBX::DataModel::Lock lock(target);
		target->create<RBX::ScriptContext>()->executeInNewThread(
			RBX::Security::LocalGUI, script, fileName.c_str(), arguments
		);
	}
	catch (const std::exception& error) {
		RBX::StandardOut::singleton()->print(RBX::MESSAGE_ERROR, "%s", error.what());
		return FALSE;
	}

	return TRUE;
}

// STUB: ROBLOX 0x00459c80
void CEpikbloxDoc::FUN_00459c80()
{
	CString filter;
	filter.LoadString(208);

	CFileDialog dialog(TRUE, "lua", NULL, OFN_HIDEREADONLY | OFN_FILEMUSTEXIST, filter);
	if (dialog.DoModal() == IDOK) {
		if (!FUN_00459950(static_cast<LPCTSTR>(dialog.GetPathName())))
			AfxMessageBox("The script could not run. See Output for details.", MB_ICONEXCLAMATION);
	}
}

void CEpikbloxDoc::OnCloudSave() { ClassicPlaces::save(this,cloudState,false); }
void CEpikbloxDoc::OnCloudPublish() { ClassicPlaces::save(this,cloudState,true); }

void CEpikbloxDoc::OnModelFile(UINT id)
{
	CFileDialog dialog(TRUE,"rbxm",NULL,OFN_FILEMUSTEXIST,"Classic models (*.rbxm)|*.rbxm|All files|*.*||");
	if (dialog.DoModal()==IDOK) try { m_unk0x78->insertModelFile(dialog.GetPathName(),id==32801); }
	catch (const std::exception& e) { AfxMessageBox(e.what()); }
}
void CEpikbloxDoc::OnSaveSelection()
{
	if (!FUN_00403290()->create<RBX::Selection>()->size()) return;
	CFileDialog dialog(FALSE,"rbxm",NULL,OFN_OVERWRITEPROMPT,"Classic models (*.rbxm)|*.rbxm||");
	if (dialog.DoModal()==IDOK && FAILED(m_unk0x78->SaveSelectionToFile(CComBSTR(dialog.GetPathName()))))
		AfxMessageBox("The selected model could not be saved.");
}
void CEpikbloxDoc::refreshTestView()
{
    POSITION pos=GetFirstViewPosition();
    while(pos){
        CEpikbloxView* view=DYNAMIC_DOWNCAST(CEpikbloxView,GetNextView(pos));
        if(view){view->OnInitialUpdate();ActiveDocView::FUN_004054f0(true,this);}
    }
}
void CEpikbloxDoc::startTest()
{
    if(playWorld){
        playWorld->FUN_0046edc0()->create<RBX::RunService>()->run();
        return;
    }
    CComObject<CWorkspace>* raw=NULL;
    if(FAILED(CComObject<CWorkspace>::CreateInstance(&raw)))throw std::runtime_error("Could not create the test world.");
    CComPtr<CComObject<CWorkspace> > candidate(raw);
    {
        std::stringstream snapshot;
        m_unk0x78->writePlace(snapshot);
        candidate->FUN_0046edc0()->ensurePlaceServices(true);
        candidate->FUN_0046ef00(snapshot);
    }
    playWorld.Attach(candidate.Detach());
    try {
        refreshTestView();
        ClassicGame::startSimulation(playWorld->FUN_0046edc0());
    } catch (...) {
        CComPtr<CComObject<CWorkspace> > failedWorld;
        failedWorld.Attach(playWorld.Detach());
        refreshTestView();
        throw;
    }
}
void CEpikbloxDoc::stopTest()
{
    if(!playWorld){
        FUN_00403290()->create<RBX::RunService>()->FUN_00569480(RBX::RS_NORMAL);
        return;
    }
    CComPtr<CComObject<CWorkspace> > previous(playWorld.p);
    {RBX::DataModel::Lock lock(previous->FUN_0046edc0());previous->FUN_0046edc0()->create<RBX::RunService>()->FUN_00569480(RBX::RS_NORMAL);}
    theApp.closeScriptTabs(previous->FUN_0046edc0().get());
    playWorld.Release();refreshTestView();
}
void CEpikbloxDoc::OnPauseTest()
{
    if(playWorld)playWorld->FUN_0046edc0()->create<RBX::RunService>()->FUN_00569480(RBX::RS_PAUSED);
}
void CEpikbloxDoc::OnUpdatePauseTest(CCmdUI* ui)
{
    ui->Enable(playWorld && playWorld->FUN_0046edc0()->create<RBX::RunService>()->getRunState()==RBX::RS_RUNNING);
}
void CEpikbloxDoc::OnUpdateStopTest(CCmdUI* ui)
{
    ui->Enable(playWorld || FUN_00403290()->create<RBX::RunService>()->getRunState()!=RBX::RS_NORMAL);
}
void CEpikbloxDoc::OnUpdatePlay(CCmdUI* ui)
{
    ui->Enable(ClassicPlaces::canPlay() && (!playWorld || playWorld->FUN_0046edc0()->create<RBX::RunService>()->getRunState()==RBX::RS_PAUSED));
}
void CEpikbloxDoc::OnSolo()
{
    if(!ClassicPlaces::canPlay())return;
    try{startTest();}catch(const std::exception& e){AfxMessageBox(e.what());}
}
BOOL CEpikbloxDoc::OnCmdMsg(UINT id,int code,void* extra,AFX_CMDHANDLERINFO* handler)
{
    if(playWorld && (code==CN_COMMAND || code==CN_UPDATE_COMMAND_UI) &&
       (m_unk0x58.count(id) || id==4825 || id==33016 || id==32780 || id==32800 || id==32801 || id==4812 || id==32950)){
        if(code==CN_UPDATE_COMMAND_UI)static_cast<CCmdUI*>(extra)->Enable(FALSE);
        return TRUE;
    }
    return VerbBinder<CEpikbloxDoc,CDocument>::OnCmdMsg(id,code,extra,handler);
}

void CEpikbloxDoc::OnImportLDraw()
{
    CFileDialog file(TRUE,"ldr",NULL,OFN_FILEMUSTEXIST|OFN_HIDEREADONLY,"LDraw brick models (*.ldr;*.mpd;*.dat)|*.ldr;*.mpd;*.dat||");
    if(file.DoModal()!=IDOK)return;
    try{boost::shared_ptr<RBX::DataModel> dm=FUN_00403290();RBX::DataModel::Lock lock(dm);CWaitCursor wait;StudioEdit::importLDraw(dm.get(),file.GetPathName());}
    catch(const std::exception& e){AfxMessageBox(e.what(),MB_ICONEXCLAMATION);}
}
void CEpikbloxDoc::OnInsertPart()
{
    boost::shared_ptr<RBX::DataModel> model=FUN_00403290();RBX::DataModel::Lock lock(model);
    try{StudioEdit::insertPart(model.get(),model->getWorkspace());}catch(const std::exception& e){AfxMessageBox(e.what());}
}

void CEpikbloxDoc::OnInsertTool()
{
	boost::shared_ptr<RBX::DataModel> model=FUN_00403290(); RBX::DataModel::Lock lock(model);
	boost::shared_ptr<RBX::Instance> item=RBX::AbstractFactoryProduct<RBX::Instance>::create(RBX::Name::lookup("Tool"));
	if (!item) return;
	std::auto_ptr<RBX::UndoState> before(new RBX::UndoState);std::auto_ptr<RBX::RedoState> after(new RBX::RedoState);
	before->addParentProperty(*item);item->setParent(model->create<RBX::StarterPackService>());after->addParentProperty(*item);
	model->pushState("Insert Tool",before.release(),after.release());
	model->create<RBX::Selection>()->setSelection(item.get());
}

// clang-format off
BEGIN_MESSAGE_MAP(CEpikbloxDoc, CDocument)
	ON_COMMAND(4812,OnCloudSave)
	ON_COMMAND(32950,OnCloudPublish)
	ON_COMMAND_RANGE(32800,32801,OnModelFile)
	ON_COMMAND(32805,OnSaveSelection)
    ON_COMMAND(32967,OnPauseTest)
    ON_UPDATE_COMMAND_UI(32967,OnUpdatePauseTest)
    ON_COMMAND(32968,stopTest)
    ON_UPDATE_COMMAND_UI(32968,OnUpdateStopTest)
	ON_COMMAND(32966,OnSolo)
	ON_UPDATE_COMMAND_UI(32966,OnUpdatePlay)
	ON_COMMAND(33028,OnSolo)
	ON_UPDATE_COMMAND_UI(33028,OnUpdatePlay)
	ON_COMMAND(32780,OnInsertTool)
	ON_COMMAND(4825,OnInsertPart)
    ON_COMMAND(33016,OnImportLDraw)
	ON_NOTIFY(CBN_XTP_EXECUTE, 0x80c3, FUN_004588a0)
	ON_UPDATE_COMMAND_UI(0x80c3, FUN_00453eb0)
	ON_UPDATE_COMMAND_UI(0xbb, FUN_00455ff0)
	ON_UPDATE_COMMAND_UI(0xbe, FUN_004590a0)
END_MESSAGE_MAP()
// clang-format on
