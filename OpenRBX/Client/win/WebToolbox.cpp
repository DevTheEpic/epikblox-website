#include "WebToolbox.h"

IMPLEMENT_DYNCREATE(CWebToolbox, CSecureHtmlView)

#include "ModelToolbox.h"
#include "MainFrm.h"
#include "EpikbloxDoc.h"
#include "ClassicPlaces.h"
#include "StudioEdit.h"
#include "v8datamodel/ModelInstance.h"
#include "v8datamodel/PartInstance.h"

IMPLEMENT_DYNCREATE(CModelToolbox,CView)
BEGIN_MESSAGE_MAP(CModelToolbox,CView)
    ON_WM_SIZE()
    ON_COMMAND_RANGE(52010,52013,OnAction)
END_MESSAGE_MAP()

void CModelToolbox::OnInitialUpdate()
{
    CView::OnInitialUpdate();
    const char* names[]={"Browse shared models...","Share selected model...","Insert staircase","Insert noob NPC"};
    for(int i=0;i<4;++i){
        if(!actions[i].GetSafeHwnd()){
            actions[i].Create(names[i],WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_PUSHBUTTON,CRect(0,0,1,1),this,52010+i);
            actions[i].SendMessage(WM_SETFONT,(WPARAM)::GetStockObject(DEFAULT_GUI_FONT));
        }
    }
    layout();
}
void CModelToolbox::layout()
{
    CRect r;GetClientRect(r);
    for(int i=0;i<4;++i)if(actions[i].GetSafeHwnd())
        actions[i].MoveWindow(7,7+35*i,std::max(20,r.Width()-14),29);
}
void CModelToolbox::OnSize(UINT type,int cx,int cy)
{
    CView::OnSize(type,cx,cy);layout();
}
void CModelToolbox::OnAction(UINT command)
{
    CMDIFrameWnd* frame=DYNAMIC_DOWNCAST(CMDIFrameWnd,AfxGetMainWnd());
    CMDIChildWnd* child=frame?frame->MDIGetActive():NULL;
    CEpikbloxDoc* doc=child?DYNAMIC_DOWNCAST(CEpikbloxDoc,child->GetActiveDocument()):NULL;
    if(!doc || doc->testing() || !doc->FUN_00403290() || doc->FUN_00403290()->create<RBX::RunService>()->getRunState()!=RBX::RS_NORMAL){
        AfxMessageBox("Open a place and stop the playtest to use the Toolbox.");return;
    }
    try{
        if(command<=52011){ClassicPlaces::toolboxModel(doc,command==52011);return;}
        boost::shared_ptr<RBX::DataModel> dm=doc->FUN_00403290();
        RBX::DataModel::Lock lock(dm);
        if(command==52013){StudioEdit::insertNpc(dm.get(),dm->getWorkspace());return;}
        boost::shared_ptr<RBX::ModelInstance> stairs=RBX::Creatable<RBX::Instance>::create<RBX::ModelInstance>();
        stairs->setName("Staircase");
        for(int i=0;i<6;++i){
            boost::shared_ptr<RBX::PartInstance> step=RBX::Creatable<RBX::Instance>::create<RBX::PartInstance>();
            step->setName("Step");step->setAnchored(true);
            step->setPartSizeXml(G3D::Vector3(6,i+1,2));
            step->setCoordinateFrame(G3D::CoordinateFrame(G3D::Vector3(0,(i+1)*.5f,i*2.f)));
            step->setParent(stairs.get());
        }
        StudioEdit::place(dm.get(),stairs.get());StudioEdit::insert(dm.get(),dm->getWorkspace(),stairs);
    }catch(const std::exception& e){AfxMessageBox(e.what(),MB_ICONEXCLAMATION);}
}
