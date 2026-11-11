#pragma once
class CModelToolbox : public CView
{
    DECLARE_DYNCREATE(CModelToolbox)
    CButton actions[4];
    void layout();
protected:
    virtual void OnInitialUpdate();
    virtual void OnDraw(CDC*) {}
    afx_msg void OnSize(UINT type,int cx,int cy);
    afx_msg void OnAction(UINT command);
    DECLARE_MESSAGE_MAP()
};
