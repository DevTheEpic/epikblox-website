#pragma once
class CDeclarationView : public CEditView {
    DECLARE_DYNCREATE(CDeclarationView)
protected:
    CDeclarationView();
public:
    virtual ~CDeclarationView();
    virtual void OnInitialUpdate();
    DECLARE_MESSAGE_MAP()
};
