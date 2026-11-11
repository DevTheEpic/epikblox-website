#ifndef EPIKBLOXDOC_H
#define EPIKBLOXDOC_H

#include "VerbBinder.h"
#include "Workspace.h"
#include "decomp.h"
#include "v8datamodel/Unknown005d2700.h"

#include <boost/scoped_ptr.hpp>
#include <boost/shared_ptr.hpp>
#include <memory>
#include <string>
#include <vector>

class CEpikbloxDoc;

// VTABLE: ROBLOX 0x008010c4
// SIZE 0x14
class PasteVerb : public RBX::Verb
{
public:
	// FUNCTION: ROBLOX 0x00410000
	PasteVerb(RBX::DataModel* dataModel, bool pasteInto)
		: RBX::Verb(dataModel, pasteInto ? "PasteInto" : "Paste"), m_unk0x0c(dataModel), m_unk0x10(pasteInto)
	{
	}

	virtual bool isEnabled() const;
	virtual void doIt(RBX::IDataState* dataState);
	bool canPasteIn(RBX::Instance* parent) const;
	void pasteIn(RBX::Instance* parent);

private:
	RBX::DataModel* m_unk0x0c; // 0x0c
	bool m_unk0x10;            // 0x10
};

DECOMP_SIZE_ASSERT(PasteVerb, 0x14)

// VTABLE: ROBLOX 0x00801120
// SIZE 0x28
class CutVerb : public RBX::DeleteSelectionVerb
{
public:
	// FUNCTION: ROBLOX 0x00410470
	CutVerb(RBX::DataModel* dataModel) : RBX::DeleteSelectionVerb(dataModel, dataModel, "Cut") {}

	virtual void doIt(RBX::IDataState* dataState);
};

DECOMP_SIZE_ASSERT(CutVerb, 0x28)

// VTABLE: ROBLOX 0x008010f0
// SIZE 0x24
class CopyVerb : public RBX::EditSelectionVerb
{
public:
	// FUNCTION: ROBLOX 0x00410060
	CopyVerb(RBX::DataModel* dataModel) : RBX::EditSelectionVerb("Copy", dataModel) {}

	virtual ~CopyVerb() {}

	// SYNTHETIC: ROBLOX 0x00410440
	// CopyVerb::`scalar deleting destructor'

	virtual void doIt(RBX::IDataState* dataState);
};

DECOMP_SIZE_ASSERT(CopyVerb, 0x24)

// SIZE 0x10
class ReportAbuseVerb : public RBX::Verb
{
public:
	ReportAbuseVerb(RBX::VerbContainer* p_unk0x04, CEpikbloxDoc* p_unk0x08)
		: RBX::Verb(p_unk0x04, "ReportAbuse"), m_unk0x0c(p_unk0x08)
	{
	}

	virtual bool isEnabled() const;
	virtual void doIt(RBX::IDataState* dataState);

private:
	CEpikbloxDoc* m_unk0x0c; // 0x0c
};

DECOMP_SIZE_ASSERT(ReportAbuseVerb, 0x10)

// SIZE 0x10
class ExitCommand : public RBX::Verb
{
public:
	ExitCommand(RBX::VerbContainer* p_unk0x04, CEpikbloxDoc* p_unk0x08)
		: RBX::Verb(p_unk0x04, "Exit"), m_unk0x0c(p_unk0x08)
	{
	}

	virtual void doIt(RBX::IDataState* dataState);

private:
	CEpikbloxDoc* m_unk0x0c; // 0x0c
};

DECOMP_SIZE_ASSERT(ExitCommand, 0x10)

// SIZE 0x7c
class CEpikbloxDoc : public VerbBinder<CEpikbloxDoc, CDocument>
{
public:
	// FUNCTION: ROBLOX 0x00403290
	boost::shared_ptr<RBX::DataModel> FUN_00403290() const
	{
		if (m_unk0x78) {
			return m_unk0x78->FUN_0046edc0();
		}

		return boost::shared_ptr<RBX::DataModel>();
	}

	DECLARE_DYNCREATE(CEpikbloxDoc)

	// SYNTHETIC: ROBLOX 0x00453ea0
	// ?GetThisClass@CRobloxDoc@@SGPAUCRuntimeClass@@XZ

protected:
	CEpikbloxDoc();

public:
	virtual ~CEpikbloxDoc();

    IWorkspace* getWorkspaceInterface() const { return m_unk0x78; }
    CComObject<CWorkspace>* displayWorkspace() const { return playWorld ? playWorld.p : m_unk0x78; }
    bool testing() const { return playWorld!=NULL; }
    void startTest();
    void stopTest();
    virtual BOOL OnCmdMsg(UINT id,int code,void* extra,AFX_CMDHANDLERINFO* handler);
	RBX::VerbContainer* FUN_004558a0();
	void FUN_00456c00(int id, RBX::Verb* verb);
	void FUN_00456c50(int id, RBX::Verb* verb);
	void FUN_00456d30();

	virtual BOOL OnNewDocument();
	virtual BOOL DoSave(LPCTSTR path,BOOL replace=TRUE);
	virtual BOOL OnSaveDocument(LPCTSTR path);
	virtual BOOL IsModified();
	virtual void DeleteContents();
	virtual BOOL OnOpenDocument(LPCTSTR lpszPathName);
	BOOL FUN_00459950(std::string p_unk0x04);
	void FUN_00459c80();

protected:
	afx_msg void OnModelFile(UINT id);
	afx_msg void OnCloudSave();
	afx_msg void OnCloudPublish();
	afx_msg void OnSaveSelection();
	afx_msg void OnSolo();
	afx_msg void OnPauseTest();
	afx_msg void OnUpdatePauseTest(CCmdUI* ui);
	afx_msg void OnUpdateStopTest(CCmdUI* ui);
	afx_msg void OnUpdatePlay(CCmdUI* ui);
	afx_msg void OnInsertTool();
	afx_msg void OnInsertPart();
    afx_msg void OnImportLDraw();
	afx_msg void FUN_00453eb0(CCmdUI* pCmdUI);
	afx_msg void FUN_00455ff0(CCmdUI* pCmdUI);
	afx_msg void FUN_004590a0(CCmdUI* pCmdUI);
	afx_msg void FUN_004588a0(NMHDR* pNMHDR, LRESULT* pResult);

	DECLARE_MESSAGE_MAP()

private:
	friend class CEpikbloxView;
	CString cloudState;
	CComPtr<CComObject<CWorkspace> > playWorld;
	void refreshTestView();

	std::auto_ptr<XmlElement> m_unk0x60;               // 0x60
	std::vector<RBX::Verb*> m_unk0x64;                 // 0x64
	boost::scoped_ptr<RBX::Unknown005d2700> m_unk0x74; // 0x74
	CComObject<CWorkspace>* m_unk0x78;                 // 0x78
};



#endif // EPIKBLOXDOC_H
