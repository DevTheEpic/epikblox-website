#ifndef STANDARDOUTPUTVIEW_H
#define STANDARDOUTPUTVIEW_H

class CStandardOutputView : public CEditView
{
    DECLARE_DYNCREATE(CStandardOutputView)
protected:
    CStandardOutputView() {}
    virtual ~CStandardOutputView();
    virtual void OnInitialUpdate();
    afx_msg LRESULT refreshOutput(WPARAM,LPARAM);
    DECLARE_MESSAGE_MAP()
public:
    static void capture(bool enable);
};

#endif
