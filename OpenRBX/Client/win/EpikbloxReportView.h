#ifndef EPIKBLOXREPORTVIEW_H
#define EPIKBLOXREPORTVIEW_H

#include "decomp.h"

// SIZE 0x3b8
class CEpikbloxReportView : public CXTPReportView
{
	DECLARE_DYNAMIC(CEpikbloxReportView)

protected:
	CEpikbloxReportView();

public:
	virtual ~CEpikbloxReportView();

private:
	undefined m_unk0x36c[0x3b8 - 0x36c]; // 0x36c
};

DECOMP_SIZE_ASSERT(CEpikbloxReportView, 0x3b8)

// SIZE 0x3b8
class CEpikbloxReportDocView : public CEpikbloxReportView
{
	DECLARE_DYNCREATE(CEpikbloxReportDocView)

	// SYNTHETIC: ROBLOX 0x0045ac00
	// ?GetThisClass@CRobloxReportDocView@@SGPAUCRuntimeClass@@XZ

	// SYNTHETIC: ROBLOX 0x0045ac10
	// ?_GetBaseClass@CRobloxReportDocView@@KGPAUCRuntimeClass@@XZ

	// SYNTHETIC: ROBLOX 0x0045ac20
	// ?GetRuntimeClass@CRobloxReportPaneView@@UBEPAUCRuntimeClass@@XZ

protected:
	CEpikbloxReportDocView() {}

	virtual void OnActivateView(BOOL bActivate, CView* pActivateView, CView* pDeactiveView); // vtable+0x168
};

DECOMP_SIZE_ASSERT(CEpikbloxReportDocView, 0x3b8)

// SIZE 0x3bc
class CEpikbloxReportPaneView : public CEpikbloxReportView
{
	DECLARE_DYNCREATE(CEpikbloxReportPaneView)

protected:
	CEpikbloxReportPaneView() {}

private:
	undefined4 m_unk0x3b8; // 0x3b8
};

DECOMP_SIZE_ASSERT(CEpikbloxReportPaneView, 0x3bc)

#endif // EPIKBLOXREPORTVIEW_H
