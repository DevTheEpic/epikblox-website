#ifndef DXUSERINPUT_H
#define DXUSERINPUT_H
#include "util/UIEvent.h"
#include "util/UserInputBase.h"
#include <atlsync.h>
#include <boost/shared_ptr.hpp>

namespace RBX { class DataModel; }

#include "ClassicMenu.h"
class DxUserInput : public RBX::UserInputBase
{
	ClassicMenu playMenu;
	CWnd* window;
	boost::shared_ptr<RBX::DataModel> model;
	mutable ATL::CCriticalSection keyLock;
	bool keys[SDLK_LAST];
	volatile LONG wrap;
	CPoint previous;
	int wheelRemainder;
	bool draggingLeft, draggingRight, rawMouse, pointerLocked;
	CPoint anchor, rightAnchor, restorePoint, absoluteMouse;
	bool haveAbsolute;
	DWORD lastRawMotion;
	void lockPointer(CPoint point);
	void unlockPointer();
	void orbit(long dx,long dy);
	void mouseEvent(RBX::UIEvent::EventType type, CPoint point);
protected:
	virtual G3D::Vector2 getCursorPosition();
	virtual G3D::ReferenceCountedPointer<RBX::TextureProxyBase> getGameCursor(RBX::Adorn*);
public:
	DxUserInput(CWnd* window, RBX::DataModel* model);
	virtual ~DxUserInput();
	virtual void setWrapMode(WrapMode mode);
	virtual WrapMode getWrapMode() const { return static_cast<WrapMode>(wrap); }
	virtual void centerCursor();
	void drawPlayMenu(RBX::Adorn* adorn) { playMenu.draw(adorn,model.get()); }
	bool applyCursor();
	void syncPointer();
	enum { syncPointerMessage = WM_APP+91 };
	virtual bool keyDown(SDLKey key) const;
	virtual void setKeyState(SDLKey key, bool down);
	void FUN_0046be50(bool focused);
	void FUN_0046ca90();
	void FUN_0046cbc0(UINT message, int wParam, LPARAM lParam);
	void FUN_0046d0a0() {}
};
#endif
