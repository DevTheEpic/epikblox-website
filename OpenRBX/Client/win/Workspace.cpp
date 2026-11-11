#include "Workspace.h"

#include "Content.h"
#include "InstanceExplorer.h"
#include "LogManager.h"
#include "util/ContentProvider.h"
#include "v8datamodel/Commands.h"
#include "v8datamodel/Selection.h"
#include "v8datamodel/TimerService.h"
#include "v8xml/SerializerV2.h"
#include "v8xml/XmlSerializer.h"

#include <algorithm>
#include <boost/bind.hpp>
#include <fstream>

// FUNCTION: ROBLOX 0x0046ee10
void CWorkspace::onEvent(const RBX::Workspace* source, RBX::DrawChanged event)
{
	m_unk0x2c->invalidateRunViews();
}

// FUNCTION: ROBLOX 0x0046ee30
CWorkspace::~CWorkspace()
{
}

// STUB: ROBLOX 0x0046ef00
void CWorkspace::FUN_0046ef00(std::istream& stream)
{
	RBX::DataModel::Lock lock(m_unk0x24);
	SerializerV2().load(stream, m_unk0x24.get(), &archiveIds);
	for (RBX::PlaceReferents::iterator it=archiveIds.begin(); it!=archiveIds.end();) {
		const std::string& id=it->first;
		if (id.empty() || id.size()>96 || id=="null" || id=="nil" ||
			id.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_{}:-")!=std::string::npos)
			archiveIds.erase(it++);
		else ++it;
	}
	FUN_0046edf0()->joinAllHack();
}

// FUNCTION: ROBLOX 0x0046efb0
void CWorkspace::onEvent(const RBX::Selection* source, RBX::SelectionChanged event)
{
	m_unk0x2c->invalidateRunViews();
}

// FUNCTION: ROBLOX 0x0046f010
CWorkspace::CWorkspace()
{
}

// FUNCTION: ROBLOX 0x0046f040
static void checkTimerReference(const XmlElement* element,const RBX::Instance* timer,const RBX::Instance* owner)
{
    if(element->getTag()==name_Ref){
        RBX::InstanceHandle reference;
        if(element->getValue(reference) && reference.getTarget().get()==timer){
            const RBX::Name* descriptor=NULL;
            std::string property;
            if(element->findAttributeValue(name_name,descriptor) && descriptor)property=descriptor->toString();
            else element->findAttributeValue(name_name,property);
            std::string path=owner->getName();
            for(const RBX::Instance* p=owner->getParent();p && p->getParent();p=p->getParent())path=p->getName()+"."+path;
            throw std::runtime_error(path+"."+property+" points at the internal Timer service. Clear or replace that reference before saving.");
        }
    }
    if(element->getTag()==tag_Item){
        const XmlAttribute* referent=element->findAttribute(name_referent);RBX::InstanceHandle handle;
        if(referent && referent->getValue(handle) && handle.getTarget())owner=handle.getTarget().get();
    }
    for(const XmlElement* child=element->firstChild();child;child=child->nextSibling())checkTimerReference(child,timer,owner);
}

typedef std::map<RBX::Instance*,std::string> SavedIds;

static void assignSavedId(XmlNameValuePair* value,RBX::PlaceReferents& archive,SavedIds& active)
{
	RBX::InstanceHandle handle;
	if (!value || value->getValueType()!=XmlNameValuePair::HANDLE || !value->getValue(handle) || handle.empty()) return;
	boost::shared_ptr<RBX::Instance> target=handle.getTarget();
	std::string& id=active[target.get()];
	if (id.empty()) {
		RBX::Guid::Data guid;
		target->getGuid().extract(guid);
		id="E"+guid.readableString(32);
		while (archive.count(id)) RBX::Guid::generateGUID(id);
		archive.insert(std::make_pair(id,boost::weak_ptr<RBX::Instance>(target)));
	}
	value->setValue(id);
}

static void assignPlaceIds(XmlElement* node,RBX::PlaceReferents& archive,SavedIds& active)
{
	if (node->getTag()==tag_Item) assignSavedId(node->findAttribute(name_referent),archive,active);
	else if (node->getTag()==name_Ref || node->getTag()==tag_External) assignSavedId(node,archive,active);
	for (XmlElement* child=node->firstChild(); child; child=child->nextSibling()) {
		if (child->getTag()==tag_Item || child->getTag()==tag_Properties || child->getTag()==name_Ref || child->getTag()==tag_External)
			assignPlaceIds(child,archive,active);
	}
}

std::auto_ptr<XmlElement> CWorkspace::FUN_0046f040()
{
	std::auto_ptr<XmlElement> root(SerializerV2::newRootElement());
	RBX::DataModel::Lock lock(m_unk0x24);
    for(unsigned i=0;i<m_unk0x24->numChildren();++i){
        RBX::Instance* child=m_unk0x24->getChild(i);
        if(dynamic_cast<RBX::TimerService*>(child)){
            if(child->numChildren())throw std::runtime_error("Move "+child->getChild(0)->getName()+" out of the runtime Timer service before saving.");
            continue;
        }
        XmlElement* item=child->write();
        if(item)root->addChild(item);
    }
    if(RBX::TimerService* timer=m_unk0x24->find<RBX::TimerService>())checkTimerReference(root.get(),timer,m_unk0x24.get());
	SavedIds active;
	for (RBX::PlaceReferents::iterator it=archiveIds.begin(); it!=archiveIds.end();) {
		boost::shared_ptr<RBX::Instance> object=it->second.lock();
		if (object) { active.insert(std::make_pair(object.get(),it->first)); ++it; }
		else archiveIds.erase(it++);
	}
	assignPlaceIds(root.get(),archiveIds,active);
	return root;
}

void CWorkspace::writePlace(std::ostream& stream)
{
    std::auto_ptr<XmlElement> root=FUN_0046f040();
    TextXmlWriterWithEmbeddedContent writer(stream);
    writer.serialize(root.get());
    if(!stream)throw std::runtime_error("Could not copy the place for playtesting.");
}

// FUNCTION: ROBLOX 0x0046f230
void FUN_0046f230(HRESULT hr, const GUID& guid)
{
	COleException* exception = new COleException;
	exception->m_sc = hr;
	char message[1024];
	exception->GetErrorMessage(message, 1024);
	AtlReportError(guid, message, 0, NULL, GUID_NULL, hr);
	throw exception;
}

static void checkResult(HRESULT hr)
{
	if (FAILED(hr)) FUN_0046f230(hr, CLSID_Workspace);
}

// FUNCTION: ROBLOX 0x0046f420
void CWorkspace::FUN_0046f420()
{
	if (m_unk0x24) {
		{
			RBX::DataModel::Lock lock(m_unk0x24);
			RBX::stopListening<RBX::Selection, RBX::SelectionChanged>(m_unk0x24->find<RBX::Selection>(), this);
			RBX::stopListening<RBX::Workspace, RBX::DrawChanged>(m_unk0x24->getWorkspace(), this);
		}

		m_unk0x2c.reset();
		RBX::DataModel::closeDataModel(m_unk0x24, true);
		m_unk0x24.reset();
	}
}

// STUB: ROBLOX 0x0046f970
STDMETHODIMP CWorkspace::ExecUrlScript(
	BSTR url, VARIANT arg1, VARIANT arg2, VARIANT arg3, VARIANT arg4, SAFEARRAY** result
)
{
	if (result) *result = NULL;
	return E_NOTIMPL;
}

// FUNCTION: ROBLOX 0x0046fd00
STDMETHODIMP CWorkspace::Close()
{
	AFX_MANAGE_STATE(AfxGetAppModuleState());
	FUN_0046f420();
	return S_OK;
}

// FUNCTION: ROBLOX 0x0046fe10
HRESULT CWorkspace::FinalConstruct()
{
	m_unk0x24 = RBX::DataModel::createDataModel();

	RBX::DataModel::Lock lock(m_unk0x24);
	m_unk0x2c = RBX::shared_from(m_unk0x24->create<RBX::RunService>());
	RBX::startListening<RBX::Workspace, RBX::DrawChanged>(m_unk0x24->getWorkspace(), this);
	RBX::startListening<RBX::Selection, RBX::SelectionChanged>(m_unk0x24->create<RBX::Selection>(), this);
	return S_OK;
}

// FUNCTION: ROBLOX 0x0046ff90
void CWorkspace::FinalRelease()
{
	FUN_0046f420();
}

// FUNCTION: ROBLOX 0x0046ffa0
std::auto_ptr<XmlElement> CWorkspace::FUN_0046ffa0()
{
	std::auto_ptr<XmlElement> root(SerializerV2::newRootElement());
	RBX::DataModel::Lock lock(m_unk0x24);
	RBX::Selection* selection = RBX::ServiceProvider::create<RBX::Selection>(FUN_0046edf0());
	std::for_each(selection->begin(), selection->end(), boost::bind(&RBX::FUN_00597490, root.get(), _1));
	return root;
}

// STUB: ROBLOX 0x004700b0
HRESULT CWorkspace::FUN_004700b0(const XmlElement* root, std::ostream& stream)
{
	TextXmlWriterWithEmbeddedContent writer(stream);
	writer.serialize(root);
	return stream ? S_OK : STG_E_WRITEFAULT;
}

// Serialize beside the destination, then replace it only after a successful close.
static HRESULT saveXml(BSTR filename, const XmlElement* root)
{
	if (!filename || !*filename) return E_INVALIDARG;
	wchar_t full[MAX_PATH], temp[MAX_PATH];
	wchar_t* leaf = NULL;
	DWORD length = GetFullPathNameW(filename, MAX_PATH, full, &leaf);
	if (!length || length >= MAX_PATH || !leaf) return STG_E_INVALIDNAME;
	std::wstring directory(full, leaf - full);
	if (!GetTempFileNameW(directory.c_str(), L"epk", 0, temp))
		return HRESULT_FROM_WIN32(GetLastError());
	HRESULT result = STG_E_WRITEFAULT;
	try {
		std::ofstream stream(temp, std::ios::binary | std::ios::trunc);
		if (stream) {
			TextXmlWriterWithEmbeddedContent writer(stream);
			writer.serialize(root);
			stream.close();
			if (stream) {
				if (MoveFileExW(temp, full, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
					return S_OK;
				result = HRESULT_FROM_WIN32(GetLastError());
			}
		}
	} catch (...) {
		DeleteFileW(temp);
		throw;
	}
	DeleteFileW(temp);
	return result;
}

// FUNCTION: ROBLOX 0x00470120
STDMETHODIMP CWorkspace::SaveSelectionToFile(BSTR pathName)
{
	AFX_MANAGE_STATE(AfxGetAppModuleState());
	try {
		RBX::DataModel::Lock lock(m_unk0x24);
		return saveXml(pathName, FUN_0046ffa0().get());
	} catch (const std::exception& e) {
		return LogManager::ReportCOMError(CLSID_Workspace, e.what(), E_FAIL);
	}
}

// FUNCTION: ROBLOX 0x004702b0
void CWorkspace::FUN_004702b0(RBX::ContentId contentId, bool p_unk0x20)
{
	if (m_unk0x24->findFirstChildByName("NetworkClient")) {
		return;
	}

	RBX::DataModel::Lock lock(m_unk0x24);
	RBX::Selection* selection = RBX::ServiceProvider::create<RBX::Selection>(FUN_0046edf0());
	RBX::Instance* parent = p_unk0x20 && selection->size() == 1 ? selection->front().get() : FUN_0046edf0();
	RBX::InsertMode insertMode = p_unk0x20 ? RBX::INSERT_TO_TREE : RBX::INSERT_TO_3D_VIEW;
	RBX::PromptMode promptMode = p_unk0x20 ? RBX::SUPPRESS_PROMPTS : RBX::ALLOW_PROMPTS;
	std::vector<boost::shared_ptr<RBX::Instance> > instances;

	try {
		{
			std::auto_ptr<std::istream> stream = RBX::ContentProvider::singleton().getContent(contentId);
			if (!stream.get() || !*stream) throw std::runtime_error("Cannot open model");
			TextXmlParser machine(stream->rdbuf());
			std::auto_ptr<XmlElement> root = machine.parse();
			SerializerV2().loadInstances(root.get(), instances);
		}

		FUN_0046edf0()->insertInstances(instances, parent, insertMode, promptMode);

		if (m_unk0x2c->getRunState() == RBX::RS_NORMAL) {
			const std::vector<boost::shared_ptr<RBX::Instance> >& items = instances;
			selection->setSelection(items.begin(), items.end());
		}
	}
	catch (...) {
		std::for_each(
			instances.begin(),
			instances.end(),
			boost::bind(&RBX::Instance::setParent, _1, static_cast<RBX::Instance*>(NULL))
		);
		throw;
	}
}

// STUB: ROBLOX 0x00470640
STDMETHODIMP CWorkspace::Write(IContent** result)
{
	AFX_MANAGE_STATE(AfxGetAppModuleState());
	if (!result) return E_POINTER;
	*result = NULL;
	try {
		CComObject<CContent>* content = NULL;
		checkResult(CComObject<CContent>::CreateInstance(&content));
		CComPtr<IContent> pointer(content);
		checkResult(FUN_004700b0(FUN_0046f040().get(), content->m_unk0x0c));

		checkResult(pointer.CopyTo(result));
		return S_OK;
	}
	catch (const std::exception& e) {
		return LogManager::ReportCOMError(CLSID_Workspace, e.what(), E_FAIL);
	}
	catch (CException* e) {
		HRESULT hr = COleException::Process(e);
		e->Delete();
		return hr;
	}
}

// STUB: ROBLOX 0x004708b0
STDMETHODIMP CWorkspace::WriteSelection(IContent** result)
{
	AFX_MANAGE_STATE(AfxGetAppModuleState());
	if (!result) return E_POINTER;
	*result = NULL;
	try {
		CComObject<CContent>* content = NULL;
		checkResult(CComObject<CContent>::CreateInstance(&content));
		CComPtr<IContent> pointer(content);
		checkResult(FUN_004700b0(FUN_0046ffa0().get(), content->m_unk0x0c));

		checkResult(pointer.CopyTo(result));
		return S_OK;
	}
	catch (const std::exception& e) {
		return LogManager::ReportCOMError(CLSID_Workspace, e.what(), E_FAIL);
	}
	catch (CException* e) {
		HRESULT hr = COleException::Process(e);
		e->Delete();
		return hr;
	}
}

// STUB: ROBLOX 0x00470b20
STDMETHODIMP CWorkspace::ExecScript(
	BSTR script, VARIANT arg1, VARIANT arg2, VARIANT arg3, VARIANT arg4, SAFEARRAY** result
)
{
	if (result) *result = NULL;
	return E_NOTIMPL;
}

// FUNCTION: ROBLOX 0x00470da0
STDMETHODIMP CWorkspace::SaveToFile(BSTR pathName)
{
	AFX_MANAGE_STATE(AfxGetAppModuleState());
	try {
		RBX::DataModel::Lock lock(m_unk0x24);
		return saveXml(pathName, FUN_0046f040().get());
	}
	catch (const std::exception& e) {
		return LogManager::ReportCOMError(CLSID_Workspace, e.what(), E_FAIL);
	}
}

// FUNCTION: ROBLOX 0x00470f40
STDMETHODIMP CWorkspace::Insert(BSTR url)
{
	AFX_MANAGE_STATE(AfxGetAppModuleState());
	try {
		if (HRESULT hr = FUN_0041e630(url)) {
			CString message;
			message.Format("Untrusted Url: %s", CString(url));
			return LogManager::ReportCOMError(CLSID_Workspace, message, hr);
		}

		FUN_004702b0(RBX::ContentId(CString(url)), false);
		return S_OK;
	}
	catch (const std::exception& e) {
		return LogManager::ReportCOMError(CLSID_Workspace, e.what(), E_FAIL);
	}
}

OBJECT_ENTRY_AUTO(__uuidof(Workspace), CWorkspace)
