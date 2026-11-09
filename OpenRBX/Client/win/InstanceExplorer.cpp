#include "InstanceExplorer.h"
#include "v8datamodel/Decal.h"
#include "v8datamodel/PartInstance.h"
#include "v8datamodel/DataModel.h"
#include <fstream>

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

static void insertObject(RBX::DataModel* model, RBX::Instance* parent, boost::shared_ptr<RBX::Instance> object)
{
	if (!object || !parent || !object->canSetParent(parent)) throw std::runtime_error("Choose a compatible parent in Explorer");
	std::auto_ptr<RBX::UndoState> before(new RBX::UndoState);
	std::auto_ptr<RBX::RedoState> after(new RBX::RedoState);
	before->addParentProperty(*object);
	object->setParent(parent);
	after->addParentProperty(*object);
	model->pushState("Insert "+object->getClassName().toString(),before.release(),after.release());
	model->create<RBX::Selection>()->setSelection(object.get());
	model->setDirty(true);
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
	CFileDialog dialog(TRUE,NULL,NULL,OFN_FILEMUSTEXIST,"Images (*.png;*.jpg;*.bmp)|*.png;*.jpg;*.jpeg;*.bmp||");
	if (dialog.DoModal()!=IDOK) return;
	CString suffix=dialog.GetFileExt();suffix.MakeLower();
	const char* mime=suffix=="png"?"image/png":(suffix=="bmp"?"image/bmp":"image/jpeg");
	std::ifstream file(dialog.GetPathName(),std::ios::binary);
	if (!file) throw std::runtime_error("Could not read the image");
	RBX::ContentId id=RBX::ContentProvider::singleton().registerContent(file,RBX::Name::declare(mime,-1));
	boost::shared_ptr<RBX::Decal> object;
	if (getName().toString()=="InsertTexture") object=RBX::Creatable<RBX::Instance>::create<RBX::Texture>();
	else object=RBX::Creatable<RBX::Instance>::create<RBX::Decal>();
	object->setTexture(RBX::TextureId(id));
	insertObject(dataModel,target,object);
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
	static const char* classes[]={"Part","SpawnLocation","Model","Script","LocalScript","Tool","Hat","Sound","Camera","Decal","Texture","StringValue","IntValue","BoolValue"};
	CMenu menu;menu.CreatePopupMenu();
	for (unsigned i=0;i<sizeof(classes)/sizeof(classes[0]);++i) menu.AppendMenu(MF_STRING,1+i,classes[i]);
	CPoint point;GetCursorPos(&point);
	UINT choice=menu.TrackPopupMenu(TPM_RETURNCMD|TPM_NONOTIFY,point.x,point.y,AfxGetMainWnd());
	if (!choice || choice>sizeof(classes)/sizeof(classes[0])) return;
	boost::shared_ptr<RBX::Instance> item=RBX::AbstractFactoryProduct<RBX::Instance>::create(RBX::Name::lookup(classes[choice-1]));
	if (item && !item->canSetParent(target) && item->canSetParent(dataModel->getWorkspace())) target=dataModel->getWorkspace();
	insertObject(dataModel,target,item);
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
