#include "InstanceExplorer.h"
#include "StudioEdit.h"
#include "ClassicDialogs.h"
#include "v8datamodel/Decal.h"
#include "v8datamodel/PartInstance.h"
#include "v8datamodel/DataModel.h"

#include "util/Events.h"
#include "util/Http.h"
#include "util/scopedassign.h"
#include "v8datamodel/Selection.h"
#include "v8tree/Service.h"

#include <vector>

IMPLEMENT_DYNCREATE(CInstanceExplorer, CXTPReportView)

// FUNCTION: ROBLOX 0x0041e610
HRESULT FUN_0041e610(LPCTSTR url)
{
	return RBX::Http::trustCheck(url) ? S_OK : E_FAIL;
}

// FUNCTION: ROBLOX 0x0041e630
HRESULT FUN_0041e630(BSTR url)
{
	return FUN_0041e610(CString(url));
}

// FUNCTION: ROBLOX 0x0041e6d0
InsertDecal::InsertDecal(RBX::DataModel* dataModel, const char* name) : RBX::EditSelectionVerb(name, dataModel)
{
}

// STUB: ROBLOX 0x0041f500
RBX::Instance* InsertDecal::FUN_0041f500() const
{
	return selection->size()==1 ? dynamic_cast<RBX::PartInstance*>(selection->front().get()) : NULL;
}

// STUB: ROBLOX 0x0041f5c0
void InsertDecal::doIt(RBX::IDataState* dataState)
{
	RBX::Instance* target=FUN_0041f500();
	if (!target) return;
    HWND owner=AfxGetMainWnd()->GetSafeHwnd();
    const bool tiled=getName().toString()=="InsertTexture";
    std::vector<std::wstring> sources;
    sources.push_back(L"Enter an image asset ID");sources.push_back(L"Browse uploaded images");sources.push_back(L"Upload a PNG");
    int choice=ClassicDialogs::choose(owner,tiled?L"Insert texture":L"Insert decal",L"Choose an Epikblox image",sources);
    if(choice<0)return;
    if(choice>0){
        const wchar_t* url=choice==1 ? L"https://epikblox-website.justusguy421.workers.dev/assets?type=image" : L"https://epikblox-website.justusguy421.workers.dev/assets/upload";
        if((INT_PTR)ShellExecuteW(owner,L"open",url,NULL,NULL,SW_SHOWNORMAL)<=32)throw std::runtime_error("Could not open the asset website in your browser.");
    }
    std::wstring input;
    if (!ClassicDialogs::prompt(AfxGetMainWnd()->GetSafeHwnd(), L"Insert image",
            L"Paste the numeric image ID or its epikbloxassetid:// reference.", input)) return;
    std::wstring::size_type start=input.find_first_not_of(L" \t\r\n");
    if (start==std::wstring::npos) throw std::runtime_error("Enter the uploaded image asset ID.");
    input=input.substr(start,input.find_last_not_of(L" \t\r\n")-start+1);
    if (input.size()>40 || input.find_first_not_of(L"epikbloxastd:/0123456789")!=std::wstring::npos)
        throw std::runtime_error("Enter a numeric Epikblox image asset ID.");
    std::string uri(input.begin(),input.end());
    if (uri.find("epikbloxassetid://")!=0) uri="epikbloxassetid://"+uri;
    if (FUN_0041f500()!=target || !target->getParent()) return;
    RBX::ContentId id(uri);
    if (!id.isRegisteredAsset()) throw std::runtime_error("Enter a valid Epikblox image asset ID.");
	boost::shared_ptr<RBX::Decal> object;
	if (getName().toString()=="InsertTexture") object=RBX::Creatable<RBX::Instance>::create<RBX::Texture>();
	else object=RBX::Creatable<RBX::Instance>::create<RBX::Decal>();
	object->setTexture(RBX::TextureId(id));
	StudioEdit::insert(dataModel,target,object);
}

// STUB: ROBLOX 0x0041f810
bool InsertDecal::isEnabled() const
{
	return RBX::EditSelectionVerb::isEnabled() && FUN_0041f500();
}

// FUNCTION: ROBLOX 0x0041f880
InsertObject::InsertObject(RBX::DataModel* dataModel) : RBX::RunStateVerb("Insert Object", dataModel)
{
}

// STUB: ROBLOX 0x0041fb40
RBX::Instance* InsertObject::FUN_0041fb40() const
{
	RBX::Selection* selected=dataModel->create<RBX::Selection>();
	return selected->size()==1 ? selected->front().get() : dataModel->getWorkspace();
}

// STUB: ROBLOX 0x0041fbe0
void InsertObject::doIt(RBX::IDataState* dataState)
{
	RBX::Instance* target=FUN_0041fb40();
	if (!target) return;
	static const char* classes[]={"Folder","Model","Part","SpawnLocation","Seat","Humanoid","Tool","Hat","Camera",
		"Script","LocalScript","Sound","SpecialMesh","BlockMesh","CylinderMesh","Decal","Texture",
		"Snap","Weld","Glue","Motor","Rotate","RotateP","RotateV","StringValue","IntValue","BoolValue","NumberValue","ObjectValue"};
	CMenu menu; menu.CreatePopupMenu();
	std::vector<boost::shared_ptr<RBX::Instance> > choices;
	for (unsigned i=0;i<sizeof(classes)/sizeof(classes[0]);++i) {
		boost::shared_ptr<RBX::Instance> item=RBX::Instance::create(RBX::Name::lookup(classes[i]));
		if (item && item->canSetParent(target)) {
			choices.push_back(item);
			menu.AppendMenu(MF_STRING,choices.size(),classes[i]);
		}
	}
    const UINT npcCommand=1000;
    boost::shared_ptr<RBX::Instance> model=RBX::Instance::create(RBX::Name::lookup("Model"));
    if(model && model->canSetParent(target))menu.AppendMenu(MF_STRING,npcCommand,"NPC (classic noob)");
	CPoint point; GetCursorPos(&point);
	UINT choice=menu.TrackPopupMenu(TPM_RETURNCMD|TPM_NONOTIFY,point.x,point.y,AfxGetMainWnd());
    if(choice==npcCommand){StudioEdit::insertNpc(dataModel,target);return;}
    if(choice && choice<=choices.size()){
        boost::shared_ptr<RBX::Instance> object=choices[choice-1];
        if(dynamic_cast<RBX::PartInstance*>(object.get()))StudioEdit::place(dataModel,object.get());
        StudioEdit::insert(dataModel,target,object);
    }
}

// STUB: ROBLOX 0x0041fef0
bool InsertObject::isEnabled() const
{
	return FUN_0041fb40() != NULL;
}

// FUNCTION: ROBLOX 0x00420050
CString CInstanceRecord::CNameItem::GetCaption(CXTPReportColumn* pColumn)
{
	return m_unk0x7c->getName().c_str();
}

// FUNCTION: ROBLOX 0x004202e0
int CInstanceExplorer::OnCreate(LPCREATESTRUCT lpCreateStruct)
{
	if (CXTPReportView::OnCreate(lpCreateStruct) == -1) {
		return -1;
	}

	CXTPReportControl& report = GetReportCtrl();
	report.GetReportHeader()->AllowColumnSort(TRUE);
	report.GetReportHeader()->AllowColumnRemove(FALSE);
	report.GetReportHeader()->SetAutoColumnSizing(TRUE);

	CXTPReportColumn* column = report.AddColumn(new CXTPReportColumn(0, "Name", 300));
	column->SetTreeColumn(TRUE);
	column->SetEditable(FALSE);
	return 0;
}

// STUB: ROBLOX 0x00420530
void CInstanceExplorer::VTable0x08(const RBX::Instance* source, RBX::DescendentRemoving event)
{
	CXTPReportRecords* records = GetReportCtrl().GetRecords();
	for (int i = records->GetCount() - 1; i >= 0; i--) {
		if (static_cast<CInstanceRecord*>(records->GetAt(i))->m_unk0x54.get() == event.instance.get()) {
			records->RemoveAt(i);
			break;
		}
	}

	if (!m_unk0x3ac) {
		GetReportCtrl().Populate();
	}
}

// FUNCTION: ROBLOX 0x004206b0
CInstanceRecord::CInstanceRecord(boost::shared_ptr<RBX::Instance> instance) : m_unk0x54(instance)
{
	AddItem(new CNameItem(instance.get()));
	AddItem(new CXTPReportRecordItemText(instance->getClassName().toString().c_str()));
}

// FUNCTION: ROBLOX 0x004207f0
CInstanceRecord::~CInstanceRecord()
{
}

// STUB: ROBLOX 0x004208d0
void CInstanceExplorer::VTable0x08(const RBX::Instance* source, RBX::DescendentAdded event)
{
	CInstanceRecord* record = new CInstanceRecord(shared_from(event.instance.get()));
	GetReportCtrl().AddRecord(record);

	if (!m_unk0x3ac) {
		GetReportCtrl().Populate();
	}
}

// FUNCTION: ROBLOX 0x00421080
CInstanceExplorer::CInstanceExplorer() : m_unk0x3ac(false)
{
}

// FUNCTION: ROBLOX 0x004212d0
void CInstanceExplorer::FUN_004212d0(RBX::Instance* root)
{
	RBX::ScopedAssign<bool> assign(m_unk0x3ac, true);

	RBX::stopListening<RBX::Instance, RBX::DescendentAdded>(m_unk0x3a4, this);
	RBX::stopListening<RBX::Instance, RBX::DescendentRemoving>(m_unk0x3a4, this);

	GetReportCtrl().GetRecords()->RemoveAll();
	m_unk0x3a4 = shared_from(root);

	RBX::startListening<RBX::Instance, RBX::DescendentAdded>(m_unk0x3a4, this);
	RBX::startListening<RBX::Instance, RBX::DescendentRemoving>(m_unk0x3a4, this);

	GetReportCtrl().Populate();
}

// FUNCTION: ROBLOX 0x00421440
CInstanceExplorer::~CInstanceExplorer()
{
	FUN_004212d0(NULL);
}

// STUB: ROBLOX 0x00421580
void CInstanceExplorer::FUN_00421580(NMHDR* pNMHDR, LRESULT* pResult)
{
	RBX::Selection* selection = RBX::ServiceProvider::create<RBX::Selection>(m_unk0x3a4.get());
	std::vector<RBX::Instance*> instances;

	CXTPReportSelectedRows* rows = GetReportCtrl().GetSelectedRows();
	POSITION pos = rows->GetFirstSelectedRowPosition();
	while (pos) {
		CXTPReportRow* row = rows->GetNextSelectedRow(pos);
		RBX::Instance* instance = static_cast<CInstanceRecord*>(row->GetRecord())->m_unk0x54.get();
		instances.push_back(instance);
	}

	selection->setSelection(instances.begin(), instances.end());
}

// clang-format off
BEGIN_MESSAGE_MAP(CInstanceExplorer, CXTPReportView)
	ON_WM_CREATE()
	ON_NOTIFY(XTP_NM_REPORT_SELCHANGED, 100, FUN_00421580)
END_MESSAGE_MAP()
// clang-format on
