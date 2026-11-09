#include "ScriptDoc.h"

#include "script/Script.h"
#include "util/ContentProvider.h"
#include "util/Events.h"
#include "v8datamodel/DataModel.h"
#include "v8tree/Service.h"

#include <boost/iostreams/copy.hpp>
#include <memory>
#include <SciLexer.h>
#include <shlwapi.h>
#include <sstream>

// GLOBAL: ROBLOX 0x009544b0
static HMODULE g_unk0x009544b0;

// GLOBAL: ROBLOX 0x009544b4


IMPLEMENT_DYNCREATE(CScriptDoc, CNullDoc)
IMPLEMENT_DYNCREATE(CScriptEditor, Scintilla::CScintillaView)

CScriptDoc::CScriptDoc()
{
}

// FUNCTION: ROBLOX 0x00467de0
void CScriptEditor::VTable0x08(const RBX::RunService* source, RBX::RunState event)
{
	m_unk0x145 = event != RBX::RS_NORMAL;
	GetCtrl().SetReadOnly(m_unk0x145 || !m_unk0x146);
}

// FUNCTION: ROBLOX 0x00467e20
BOOL CScriptEditor::PreCreateWindow(CREATESTRUCT& cs)
{
	if (!g_unk0x009544b0) {
		char path[MAX_PATH];
		if (!GetModuleFileName(NULL,path,MAX_PATH) || !PathRemoveFileSpec(path) || !PathAppend(path,"SciLexer.dll")) return FALSE;
		g_unk0x009544b0=LoadLibrary(path);
	}
	if (!g_unk0x009544b0) {AfxMessageBox("The Lua editor is missing. Extract SciLexer.dll beside EpikbloxStudio.exe.");return FALSE;}
	return CScintillaView::PreCreateWindow(cs);
}

// FUNCTION: ROBLOX 0x00467e90
void CScriptEditor::PostNcDestroy()
{
	CScintillaView::PostNcDestroy();
}

// FUNCTION: ROBLOX 0x00468a30
void CScriptEditor::OnDwellEnd(Scintilla::SCNotification* pSCNotification)
{
	Scintilla::CScintillaCtrl& ctrl = GetCtrl();
	if (ctrl.CallTipActive()) {
		ctrl.CallTipCancel();
	}
}

// FUNCTION: ROBLOX 0x00468aa0
void CScriptEditor::FUN_00468aa0()
{
	if (GetParentFrame()) {
		if (!m_unk0x134) {
			GetParentFrame()->SetWindowText("");
			return;
		}
		GetParentFrame()->SetWindowText(m_unk0x134->getName().c_str());
	}
}

// FUNCTION: ROBLOX 0x00469550
CScriptEditor::CScriptEditor() : m_unk0x130(NULL), m_unk0x144(false), m_unk0x145(false), m_unk0x146(false)
{
}

// FUNCTION: ROBLOX 0x004696d0
void CScriptEditor::FUN_004696d0()
{
	if (m_hWnd) {
		m_unk0x144 = true;
		GetCtrl().SetReadOnly(FALSE);

		if (m_unk0x134) {
			try {
				boost::recursive_mutex::scoped_lock lock(*m_unk0x128);
				m_unk0x146 = m_unk0x134->getScriptId().isNull();

				if (m_unk0x146) {
					const std::string& source=m_unk0x134->getEmbeddedCode();
					std::vector<char> current(GetCtrl().GetTextLength()+1);
					GetCtrl().GetText((int)current.size(),&current[0]);
					if (source!=&current[0]) GetCtrl().SetText(source.c_str());
				}
				else {
					std::auto_ptr<std::istream> stream(
						RBX::ContentProvider::singleton().getContent(m_unk0x134->getScriptId())
					);
					std::ostringstream text;
					boost::iostreams::copy(*stream, text, 0x1000);
					GetCtrl().SetText(text.str().c_str());
				}

				GetCtrl().SetReadOnly(m_unk0x145 || !m_unk0x146);
			}
			catch (std::exception& e) {
				CString message;
				message.Format("An error occurred while getting the script\n\n%s", e.what());
				GetCtrl().SetText(message);
				GetCtrl().SetReadOnly(FALSE);
			}
		}
		else {
			GetCtrl().SetText("");
		}

		GetCtrl().SetSavePoint();
		m_unk0x144 = false;
	}
}

// FUNCTION: ROBLOX 0x00469a70
void CScriptEditor::VTable0x0c(const RBX::Instance* source, RBX::PropertyChanged event) throw()
{
	if (&event.getDescriptor() == &RBX::Script::prop_EmbeddedSourceCode ||
		&event.getDescriptor() == &RBX::Instance::desc_Name) {
		RBX::MarshaledListener<RBX::Instance, RBX::PropertyChanged, RBX::Instance, RBX::PropertyChanged>::VTable0x0c(
			source, event
		);
	}
}

// FUNCTION: ROBLOX 0x00469aa0
void CScriptEditor::VTable0x08(const RBX::Instance* source, RBX::PropertyChanged event)
{
	if (&event.getDescriptor() == &RBX::Script::prop_EmbeddedSourceCode) {
		FUN_004696d0();
	}
	else if (&event.getDescriptor() == &RBX::Instance::desc_Name) {
		FUN_00468aa0();
	}
}

// FUNCTION: ROBLOX 0x00469b30
void CScriptEditor::FUN_00469b30(boost::shared_ptr<RBX::Script> script)
{
	if (m_unk0x134) {
		boost::recursive_mutex::scoped_lock lock(*m_unk0x128);
		RBX::stopListening<RBX::Instance, RBX::AncestorChanged>(m_unk0x134, this);
		RBX::stopListening<RBX::Instance, RBX::PropertyChanged>(m_unk0x134, this);
		RBX::stopListening<RBX::RunService, RBX::RunState>(m_unk0x13c, this);
		m_unk0x134.reset();
		m_unk0x13c.reset();
		m_unk0x128.reset();
	}

	if (script) {
		m_unk0x128 = RBX::DataModel::getMutex(script.get());
		m_unk0x134 = script;

		boost::recursive_mutex::scoped_lock lock(*m_unk0x128);
		m_unk0x13c = RBX::shared_from(RBX::ServiceProvider::find<RBX::RunService>(script.get()));
		RBX::startListening<RBX::RunService, RBX::RunState>(m_unk0x13c, this);
		RBX::startListening<RBX::Instance, RBX::PropertyChanged>(m_unk0x134, this);
		RBX::startListening<RBX::Instance, RBX::AncestorChanged>(m_unk0x134, this);
	}

	if (m_hWnd) {
		if (script) {FUN_004696d0(); FUN_00468aa0();}
	}
}

// FUNCTION: ROBLOX 0x00469e80
void CScriptEditor::onEvent(const RBX::Instance* source, RBX::AncestorChanged event)
{
	if (!event.newParent) {
		FUN_00469b30(boost::shared_ptr<RBX::Script>());
		if (m_unk0x130 && ::IsWindow(m_unk0x130->m_hWnd)) m_unk0x130->PostMessage(WM_CLOSE);
	}
}

void CScriptEditor::OnInitialUpdate()
{
	CScintillaView::OnInitialUpdate();
	m_unk0x130=GetParentFrame();
	Scintilla::CScintillaCtrl& editor=GetCtrl();
	editor.SetCodePage(65001);
	editor.StyleSetFont(STYLE_DEFAULT,"Consolas");
	editor.StyleClearAll();
	editor.SetLexer(SCLEX_LUA);
	editor.SetKeyWords(0,"and break do else elseif end false for function if in local nil not or repeat return then true until while");
	editor.StyleSetFore(SCE_LUA_WORD,RGB(0,0,170));
	editor.StyleSetFore(SCE_LUA_COMMENT,RGB(0,110,38));
	editor.StyleSetFore(SCE_LUA_COMMENTLINE,RGB(0,110,38));
	editor.StyleSetFore(SCE_LUA_STRING,RGB(150,36,32));
	editor.StyleSetFore(SCE_LUA_CHARACTER,RGB(150,36,32));
	editor.SetMarginWidthN(0,42);
	editor.SetTabWidth(4);
}

void CScriptEditor::OnChange()
{
	if (m_unk0x144 || !m_unk0x146 || m_unk0x145 || !m_unk0x134) return;
	std::vector<char> code(GetCtrl().GetTextLength()+1);
	GetCtrl().GetText((int)code.size(),&code[0]);
	boost::recursive_mutex::scoped_lock lock(*m_unk0x128);
	m_unk0x134->setEmbeddedCode(&code[0]);
	if (RBX::DataModel* world=dynamic_cast<RBX::DataModel*>(m_unk0x134->getRootAncestor())) world->setDirty(true);
}

// FUNCTION: ROBLOX 0x00469ed0
void CScriptEditor::OnUpdate(CView* pSender, LPARAM lHint, CObject* pHint)
{
	if (lHint == 1) {
		FUN_00469b30(static_cast<CScriptDoc*>(m_pDocument)->m_unk0x54);
	}
}

// FUNCTION: ROBLOX 0x00469f10
CScriptEditor::~CScriptEditor()
{
	FUN_00469b30(boost::shared_ptr<RBX::Script>());
}
