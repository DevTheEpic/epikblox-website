#include "ObjectBrowser.h"

#include "ClassTreeView.h"
#include "DeclarationView.h"
#include "MemberTreeView.h"
#include "StandardOutputView.h"
#include "util/StandardOut.h"
#include "reflection/reflection.h"
#include "v8tree/Instance.h"
#include <set>
#include <deque>

IMPLEMENT_DYNCREATE(CClassTreeView, CXTTreeView)

BEGIN_MESSAGE_MAP(CClassTreeView, CXTTreeView)
ON_WM_CREATE()
ON_NOTIFY_REFLECT(TVN_SELCHANGED, FUN_0043a280)
END_MESSAGE_MAP()

// FUNCTION: ROBLOX 0x00437590
CClassTreeView::~CClassTreeView()
{
}

IMPLEMENT_DYNCREATE(CObjectBrowser, CView)

BEGIN_MESSAGE_MAP(CObjectBrowser, CView)
ON_WM_SIZE()
ON_WM_CREATE()
END_MESSAGE_MAP()

IMPLEMENT_DYNCREATE(CMemberTreeView, CXTTreeView)

BEGIN_MESSAGE_MAP(CMemberTreeView, CXTTreeView)
ON_WM_CREATE()
ON_NOTIFY_REFLECT(TVN_SELCHANGED, FUN_0043a240)
END_MESSAGE_MAP()

// FUNCTION: ROBLOX 0x00437620
CObjectBrowser::CObjectBrowser()
{
}

// FUNCTION: ROBLOX 0x00437690
CObjectBrowser::~CObjectBrowser()
{
}

// FUNCTION: ROBLOX 0x00437860
CMemberTreeView::CMemberTreeView() : m_unk0xa8(1), m_unk0xac(0)
{
}

// FUNCTION: ROBLOX 0x004378e0
CMemberTreeView::~CMemberTreeView()
{
}

// FUNCTION: ROBLOX 0x00437b30
CClassTreeView::CClassTreeView() : m_unk0xa8(NULL)
{
}

// STUB: ROBLOX 0x00437c50
void CObjectBrowser::OnSize(UINT nType, int cx, int cy)
{
	CView::OnSize(nType, cx, cy);
	if (nType != SIZE_MINIMIZED && m_unk0x58.m_hWnd) {
		CRect rect;
		m_unk0x58.GetClientRect(&rect);
		int height = rect.Height();
		int delta = cy - height;
		m_unk0x58.MoveWindow(0, 0, cx, cy);
		if (m_unk0x170.m_hWnd) {
			int cyCur;
			int cyMin;
			m_unk0x170.GetRowInfo(0, cyCur, cyMin);
			int top = std::min<int>(cy - 150, cyCur + delta);
			m_unk0x170.SetRowInfo(0, std::max<int>(50, top), 0);
			m_unk0x170.RecalcLayout();
		}
	}
}

// FUNCTION: ROBLOX 0x00437d30
static BOOL FUN_00437d30(CImageList& imageList, UINT nIDResource)
{
	if (!imageList.Create(16, 16, ILC_COLOR24 | ILC_MASK, 0, 1)) {
		return FALSE;
	}

	CBitmap bitmap;
	bitmap.LoadBitmap(nIDResource);
	imageList.Add(&bitmap, CXTPImageManager::GetBitmapMaskColor(bitmap, CPoint(0, 0)));
	return TRUE;
}

namespace {
using namespace RBX::Reflection;
HTREEITEM addClass(CTreeCtrl& tree,const ClassDescriptor& cls,HTREEITEM parent){
    HTREEITEM row=tree.InsertItem(cls.name.c_str(),parent,TVI_SORT);tree.SetItemData(row,(DWORD_PTR)&cls);
    for(std::vector<ClassDescriptor*>::const_iterator i=cls.derivedClasses_begin();i!=cls.derivedClasses_end();++i)addClass(tree,**i,row);
    return row;
}
bool visibleApi(const PropertyDescriptor& p){return p.isPublic();}
bool visibleApi(const FunctionDescriptor& f){return f.security==FunctionDescriptor::AnyCaller;}
bool visibleApi(const SignalDescriptor&){return true;}
template<class T> void addMembers(CTreeCtrl& tree,const ClassDescriptor* cls,const char* title){
    HTREEITEM group=NULL;std::set<std::string> listed;
    for(const ClassDescriptor* c=cls;c;c=c->getBase()){
        const MemberDescriptorContainer<T>& members=*c;
        for(typename MemberDescriptorContainer<T>::Collection::const_iterator i=members.descriptors_begin();i!=members.descriptors_end();++i){
            if(!visibleApi(**i) || !listed.insert((*i)->name.toString()).second)continue;
            if(!group)group=tree.InsertItem(title);
            HTREEITEM row=tree.InsertItem((*i)->name.c_str(),group,TVI_SORT);
            tree.SetItemData(row,(DWORD_PTR)static_cast<const MemberDescriptor*>(*i));
        }
    }
    if(group)tree.Expand(group,TVE_EXPAND);
}
}

// FUNCTION: ROBLOX 0x00437e10
int CObjectBrowser::OnCreate(LPCREATESTRUCT lpCreateStruct)
{
	if (CView::OnCreate(lpCreateStruct) == -1) {
		return -1;
	}
	if (!m_unk0x58.CreateStatic(this, 1, 2)) {
		return -1;
	}
	m_unk0x58.SetSplitterStyle(XT_SPLIT_NOBORDER);

	CCreateContext context;
	context.m_pCurrentDoc = GetDocument();
	if (!m_unk0x58.CreateView(0, 0, RUNTIME_CLASS(CClassTreeView), CSize(200, 600), &context)) {
		return -1;
	}
	if (!m_unk0x170.CreateStatic(&m_unk0x58, 2, 1, WS_CHILD | WS_VISIBLE | WS_BORDER, m_unk0x58.IdFromRowCol(0, 1))) {
		return -1;
	}
	if (!m_unk0x170.CreateView(0, 0, RUNTIME_CLASS(CMemberTreeView), CSize(300, 200), &context)) {
		return -1;
	}
	if (!m_unk0x170.CreateView(1, 0, RUNTIME_CLASS(CDeclarationView), CSize(100, 190), &context)) {
		return -1;
	}

	CClassTreeView* classes = static_cast<CClassTreeView*>(m_unk0x58.GetPane(0, 0));
	CMemberTreeView* members = static_cast<CMemberTreeView*>(m_unk0x170.GetPane(0, 0));
	CDeclarationView* declaration = static_cast<CDeclarationView*>(m_unk0x170.GetPane(1, 0));
	classes->m_unk0xa8 = members;
	classes->m_unk0xac = declaration;
	members->m_unk0xb0 = declaration;
    CTreeCtrl& tree=classes->GetTreeCtrl();tree.ModifyStyle(0,TVS_HASBUTTONS|TVS_HASLINES|TVS_LINESATROOT|TVS_SHOWSELALWAYS);
    HTREEITEM root=addClass(tree,RBX::Instance::classDescriptor(),TVI_ROOT);tree.Expand(root,TVE_EXPAND);tree.SelectItem(root);
	return 0;
}

// FUNCTION: ROBLOX 0x00438290
int CMemberTreeView::OnCreate(LPCREATESTRUCT lpCreateStruct)
{
	if (CXTTreeView::OnCreate(lpCreateStruct) == -1) {
		return -1;
	}
	if (!FUN_00437d30(m_unk0xa0, 196)) {
		return -1;
	}
	GetTreeCtrl().SetImageList(&m_unk0xa0, TVSIL_NORMAL);
	return 0;
}

// FUNCTION: ROBLOX 0x00438290 FOLDED
int CClassTreeView::OnCreate(LPCREATESTRUCT lpCreateStruct)
{
	if (CXTTreeView::OnCreate(lpCreateStruct) == -1) {
		return -1;
	}
	if (!FUN_00437d30(m_unk0xa0, 196)) {
		return -1;
	}
	GetTreeCtrl().SetImageList(&m_unk0xa0, TVSIL_NORMAL);
	return 0;
}

IMPLEMENT_DYNCREATE(CDeclarationView, CEditView)

BEGIN_MESSAGE_MAP(CDeclarationView, CEditView)
END_MESSAGE_MAP()

// FUNCTION: ROBLOX 0x00438b20
CDeclarationView::CDeclarationView()
{
}

// FUNCTION: ROBLOX 0x00438b70
void CDeclarationView::OnInitialUpdate()
{
	CEditView::OnInitialUpdate();GetEditCtrl().SetReadOnly(TRUE);
}

// FUNCTION: ROBLOX 0x00438b90
CDeclarationView::~CDeclarationView()
{
}

// STUB: ROBLOX 0x0043a240
void CMemberTreeView::FUN_0043a240(NMHDR* pNMHDR, LRESULT* pResult)
{
    *pResult=0;if(!m_unk0xb0)return;
    const RBX::Reflection::MemberDescriptor* member=reinterpret_cast<const RBX::Reflection::MemberDescriptor*>(reinterpret_cast<NMTREEVIEW*>(pNMHDR)->itemNew.lParam);
    if(!member)return;
    CString text;const RBX::Reflection::PropertyDescriptor* prop=dynamic_cast<const RBX::Reflection::PropertyDescriptor*>(member);
    text.Format("%s.%s",member->owner.name.c_str(),member->name.c_str());
    if(prop){text+="\r\n";text+=prop->type.name.c_str();text+=prop->isReadOnly()?" (read only)":" (read/write)";}
    else text+=dynamic_cast<const RBX::Reflection::FunctionDescriptor*>(member)?"\r\nMethod":"\r\nEvent";
    m_unk0xb0->SetWindowText(text);
}

// STUB: ROBLOX 0x0043a280
void CClassTreeView::FUN_0043a280(NMHDR* pNMHDR, LRESULT* pResult)
{
    *pResult=0;if(!m_unk0xa8)return;
    const RBX::Reflection::ClassDescriptor* cls=reinterpret_cast<const RBX::Reflection::ClassDescriptor*>(reinterpret_cast<NMTREEVIEW*>(pNMHDR)->itemNew.lParam);
    if(!cls)return;
    CTreeCtrl& tree=m_unk0xa8->GetTreeCtrl();tree.SetRedraw(FALSE);tree.DeleteAllItems();
    addMembers<RBX::Reflection::PropertyDescriptor>(tree,cls,"Properties");
    addMembers<RBX::Reflection::FunctionDescriptor>(tree,cls,"Methods");
    addMembers<RBX::Reflection::SignalDescriptor>(tree,cls,"Events");
    tree.SetRedraw(TRUE);tree.Invalidate();
    if(m_unk0xac)m_unk0xac->SetWindowText(cls->name.c_str());
}

void CObjectBrowser::OnDraw(CDC* pDC)
{
}

namespace {
class OutputBuffer : public RBX::Listener<RBX::StandardOut,RBX::StandardOutMessage> {
public:
    std::deque<std::string> lines;
    boost::mutex mutex;
    HWND view;
    bool posted;
    OutputBuffer():view(NULL),posted(false){}
    virtual void onEvent(const RBX::StandardOut*,RBX::StandardOutMessage entry){
        const char* prefix=entry.type==RBX::MESSAGE_ERROR?"Error   ":entry.type==RBX::MESSAGE_WARNING?"Warning   ":"";
        boost::mutex::scoped_lock guard(mutex);
        lines.push_back(std::string(prefix)+entry.message.substr(0,4096));
        if(lines.size()>300)lines.pop_front();
        if(view && !posted)posted=::PostMessage(view,WM_USER+101,0,0)!=0;
    }
};
OutputBuffer output;
}

IMPLEMENT_DYNCREATE(CStandardOutputView,CEditView)
BEGIN_MESSAGE_MAP(CStandardOutputView,CEditView)
    ON_MESSAGE(WM_USER+101,refreshOutput)
END_MESSAGE_MAP()

void CStandardOutputView::capture(bool enable)
{
    boost::shared_ptr<RBX::StandardOut> source=RBX::StandardOut::singleton();
    boost::mutex::scoped_lock guard(source->sync);
    if(enable)source->addListener(&output);
    else source->removeListener(&output);
}

void CStandardOutputView::OnInitialUpdate()
{
    CEditView::OnInitialUpdate();
    GetEditCtrl().SetReadOnly(TRUE);
    GetEditCtrl().SetLimitText(2*1024*1024);
    {boost::mutex::scoped_lock guard(output.mutex);output.view=m_hWnd;}
    refreshOutput(0,0);
}

CStandardOutputView::~CStandardOutputView()
{
    boost::mutex::scoped_lock guard(output.mutex);
    output.view=NULL;
    output.posted=false;
}

LRESULT CStandardOutputView::refreshOutput(WPARAM,LPARAM)
{
    std::string text;
    {
        boost::mutex::scoped_lock guard(output.mutex);
        output.posted=false;
        for(std::deque<std::string>::const_iterator it=output.lines.begin();it!=output.lines.end();++it){
            for(size_t i=0;i<it->size();++i){
                if((*it)[i]=='\n' && (!i || (*it)[i-1]!='\r'))text+='\r';
                text+=(*it)[i];
            }
            text+="\r\n";
        }
    }
    CEdit& control=GetEditCtrl();
    int begin,end;control.GetSel(begin,end);
    int first=control.GetFirstVisibleLine();
    const bool follow=end==control.GetWindowTextLength() || begin==end && !control.GetWindowTextLength();
    control.SetWindowText(text.c_str());
    if(follow)control.SetSel(-1,-1);
    else{control.SetSel(begin,end,TRUE);control.LineScroll(first-control.GetFirstVisibleLine());}
    return 0;
}
