#include "EpikbloxReportView.h"

#include "ActiveDocView.h"
#include "EpikbloxDoc.h"

IMPLEMENT_DYNCREATE(CEpikbloxReportDocView, CEpikbloxReportView)
IMPLEMENT_DYNAMIC(CEpikbloxReportView, CXTPReportView)
IMPLEMENT_DYNCREATE(CEpikbloxReportPaneView, CEpikbloxReportView)

CEpikbloxReportView::CEpikbloxReportView()
{
}

CEpikbloxReportView::~CEpikbloxReportView()
{
}

// FUNCTION: ROBLOX 0x0045afb0
void CEpikbloxReportDocView::OnActivateView(BOOL bActivate, CView* pActivateView, CView* pDeactiveView)
{
	CView::OnActivateView(bActivate, pActivateView, pDeactiveView);

	if (bActivate) {
		ActiveDocView::FUN_004054f0(true, static_cast<CEpikbloxDoc*>(GetDocument()));
	}
	else if (pActivateView != pDeactiveView) {
		ActiveDocView::FUN_004054f0(false, static_cast<CEpikbloxDoc*>(GetDocument()));
	}
}
