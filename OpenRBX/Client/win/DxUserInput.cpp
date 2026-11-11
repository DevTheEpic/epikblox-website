#include "DxUserInput.h"
#include "ClassicGame.h"
#include "ClassicNetwork.h"
#include "v8datamodel/DataModel.h"
#include "v8datamodel/Workspace.h"
#include "rbxgraphics/TextureProxyBase.h"
#define DIRECTINPUT_VERSION 0x0800
#include <dinput.h>
#include <windowsx.h>
#include "v8datamodel/MouseCommand.h"
#include "v8datamodel/Camera.h"

static SDLKey scanKeys[256];
static bool scanKeysReady;
static SDLKey keyFromScanCode(DWORD scanCode)
{
	if (!scanKeysReady) {
		for (int i = 0; i < 0x100; i++) {
			scanKeys[i] = SDLK_UNKNOWN;
		}

		scanKeys[DIK_ESCAPE] = SDLK_ESCAPE;
		scanKeys[DIK_1] = SDLK_1;
		scanKeys[DIK_2] = SDLK_2;
		scanKeys[DIK_3] = SDLK_3;
		scanKeys[DIK_4] = SDLK_4;
		scanKeys[DIK_5] = SDLK_5;
		scanKeys[DIK_6] = SDLK_6;
		scanKeys[DIK_7] = SDLK_7;
		scanKeys[DIK_8] = SDLK_8;
		scanKeys[DIK_9] = SDLK_9;
		scanKeys[DIK_0] = SDLK_0;
		scanKeys[DIK_MINUS] = SDLK_MINUS;
		scanKeys[DIK_EQUALS] = SDLK_EQUALS;
		scanKeys[DIK_BACK] = SDLK_BACKSPACE;
		scanKeys[DIK_TAB] = SDLK_TAB;
		scanKeys[DIK_Q] = SDLK_q;
		scanKeys[DIK_W] = SDLK_w;
		scanKeys[DIK_E] = SDLK_e;
		scanKeys[DIK_R] = SDLK_r;
		scanKeys[DIK_T] = SDLK_t;
		scanKeys[DIK_Y] = SDLK_y;
		scanKeys[DIK_U] = SDLK_u;
		scanKeys[DIK_I] = SDLK_i;
		scanKeys[DIK_O] = SDLK_o;
		scanKeys[DIK_P] = SDLK_p;
		scanKeys[DIK_LBRACKET] = SDLK_LEFTBRACKET;
		scanKeys[DIK_RBRACKET] = SDLK_RIGHTBRACKET;
		scanKeys[DIK_RETURN] = SDLK_RETURN;
		scanKeys[DIK_LCONTROL] = SDLK_LCTRL;
		scanKeys[DIK_A] = SDLK_a;
		scanKeys[DIK_S] = SDLK_s;
		scanKeys[DIK_D] = SDLK_d;
		scanKeys[DIK_F] = SDLK_f;
		scanKeys[DIK_G] = SDLK_g;
		scanKeys[DIK_H] = SDLK_h;
		scanKeys[DIK_J] = SDLK_j;
		scanKeys[DIK_K] = SDLK_k;
		scanKeys[DIK_L] = SDLK_l;
		scanKeys[DIK_SEMICOLON] = SDLK_SEMICOLON;
		scanKeys[DIK_APOSTROPHE] = SDLK_QUOTE;
		scanKeys[DIK_GRAVE] = SDLK_BACKQUOTE;
		scanKeys[DIK_LSHIFT] = SDLK_LSHIFT;
		scanKeys[DIK_BACKSLASH] = SDLK_BACKSLASH;
		scanKeys[DIK_OEM_102] = SDLK_BACKSLASH;
		scanKeys[DIK_Z] = SDLK_z;
		scanKeys[DIK_X] = SDLK_x;
		scanKeys[DIK_C] = SDLK_c;
		scanKeys[DIK_V] = SDLK_v;
		scanKeys[DIK_B] = SDLK_b;
		scanKeys[DIK_N] = SDLK_n;
		scanKeys[DIK_M] = SDLK_m;
		scanKeys[DIK_COMMA] = SDLK_COMMA;
		scanKeys[DIK_PERIOD] = SDLK_PERIOD;
		scanKeys[DIK_SLASH] = SDLK_SLASH;
		scanKeys[DIK_RSHIFT] = SDLK_RSHIFT;
		scanKeys[DIK_MULTIPLY] = SDLK_KP_MULTIPLY;
		scanKeys[DIK_LMENU] = SDLK_LALT;
		scanKeys[DIK_SPACE] = SDLK_SPACE;
		scanKeys[DIK_CAPITAL] = SDLK_CAPSLOCK;
		scanKeys[DIK_F1] = SDLK_F1;
		scanKeys[DIK_F2] = SDLK_F2;
		scanKeys[DIK_F3] = SDLK_F3;
		scanKeys[DIK_F4] = SDLK_F4;
		scanKeys[DIK_F5] = SDLK_F5;
		scanKeys[DIK_F6] = SDLK_F6;
		scanKeys[DIK_F7] = SDLK_F7;
		scanKeys[DIK_F8] = SDLK_F8;
		scanKeys[DIK_F9] = SDLK_F9;
		scanKeys[DIK_F10] = SDLK_F10;
		scanKeys[DIK_NUMLOCK] = SDLK_NUMLOCK;
		scanKeys[DIK_SCROLL] = SDLK_SCROLLOCK;
		scanKeys[DIK_NUMPAD7] = SDLK_KP7;
		scanKeys[DIK_NUMPAD8] = SDLK_KP8;
		scanKeys[DIK_NUMPAD9] = SDLK_KP9;
		scanKeys[DIK_SUBTRACT] = SDLK_KP_MINUS;
		scanKeys[DIK_NUMPAD4] = SDLK_KP4;
		scanKeys[DIK_NUMPAD5] = SDLK_KP5;
		scanKeys[DIK_NUMPAD6] = SDLK_KP6;
		scanKeys[DIK_ADD] = SDLK_KP_PLUS;
		scanKeys[DIK_NUMPAD1] = SDLK_KP1;
		scanKeys[DIK_NUMPAD2] = SDLK_KP2;
		scanKeys[DIK_NUMPAD3] = SDLK_KP3;
		scanKeys[DIK_NUMPAD0] = SDLK_KP0;
		scanKeys[DIK_DECIMAL] = SDLK_KP_PERIOD;
		scanKeys[DIK_F11] = SDLK_F11;
		scanKeys[DIK_F12] = SDLK_F12;
		scanKeys[DIK_F13] = SDLK_F13;
		scanKeys[DIK_F14] = SDLK_F14;
		scanKeys[DIK_F15] = SDLK_F15;
		scanKeys[DIK_NUMPADEQUALS] = SDLK_KP_EQUALS;
		scanKeys[DIK_NUMPADENTER] = SDLK_KP_ENTER;
		scanKeys[DIK_RCONTROL] = SDLK_RCTRL;
		scanKeys[DIK_DIVIDE] = SDLK_KP_DIVIDE;
		scanKeys[DIK_SYSRQ] = SDLK_SYSREQ;
		scanKeys[DIK_RMENU] = SDLK_RALT;
		scanKeys[DIK_PAUSE] = SDLK_PAUSE;
		scanKeys[DIK_HOME] = SDLK_HOME;
		scanKeys[DIK_UP] = SDLK_UP;
		scanKeys[DIK_PRIOR] = SDLK_PAGEUP;
		scanKeys[DIK_LEFT] = SDLK_LEFT;
		scanKeys[DIK_RIGHT] = SDLK_RIGHT;
		scanKeys[DIK_END] = SDLK_END;
		scanKeys[DIK_DOWN] = SDLK_DOWN;
		scanKeys[DIK_NEXT] = SDLK_PAGEDOWN;
		scanKeys[DIK_INSERT] = SDLK_INSERT;
		scanKeys[DIK_DELETE] = SDLK_DELETE;
		scanKeys[DIK_LWIN] = SDLK_LMETA;
		scanKeys[DIK_RWIN] = SDLK_RMETA;
		scanKeys[DIK_APPS] = SDLK_MENU;
		scanKeysReady = true;
	}

	return scanKeys[scanCode];
}

DxUserInput::DxUserInput(CWnd* wnd, RBX::DataModel* dm)
	: window(wnd), model(RBX::shared_from(dm)), wrap(WRAP_AUTO), previous(0,0),
	  wheelRemainder(0), draggingLeft(false), draggingRight(false), rawMouse(false), pointerLocked(false), haveAbsolute(false), lastRawMotion(0)
{
	memset(keys, 0, sizeof(keys));
}

DxUserInput::~DxUserInput() { FUN_0046ca90(); }

bool DxUserInput::keyDown(SDLKey key) const
{
	ATL::CCritSecLock guard(keyLock);
	return key > SDLK_UNKNOWN && key < SDLK_LAST && keys[key];
}

void DxUserInput::setKeyState(SDLKey key, bool down)
{
	ATL::CCritSecLock guard(keyLock);
	if (key > SDLK_UNKNOWN && key < SDLK_LAST) keys[key] = down;
}

void DxUserInput::FUN_0046be50(bool focused)
{
	if (!focused) {
		wheelRemainder=0;
		{
			ATL::CCritSecLock guard(keyLock);
			memset(keys, 0, sizeof(keys));
		}
		FUN_0046ca90();
	}
}

void DxUserInput::FUN_0046ca90()
{
	bool right = draggingRight, left = draggingLeft;
	draggingLeft = draggingRight = false;
	unlockPointer();
	if (right || left) {
		RBX::DataModel::Lock guard(model);
		if (right) mouseEvent(RBX::UIEvent::MOUSE_RIGHT_BUTTON_UP,previous);
		if (left) model->getWorkspace()->cancelMouseCommand();
	}
	if (window->GetSafeHwnd() && ::GetCapture() == window->GetSafeHwnd()) ::ReleaseCapture();
}

G3D::Vector2 DxUserInput::getCursorPosition()
{
	CPoint p;
	::GetCursorPos(&p);
	window->ScreenToClient(&p);
	return G3D::Vector2(p.x, p.y);
}

G3D::ReferenceCountedPointer<RBX::TextureProxyBase> DxUserInput::getGameCursor(RBX::Adorn*)
{
	return NULL; // The viewport uses the Windows class cursor.
}

void DxUserInput::centerCursor()
{
	if (window->GetSafeHwnd()) window->PostMessage(syncPointerMessage);
}

void DxUserInput::setWrapMode(WrapMode mode)
{
	if (InterlockedExchange(&wrap,mode)!=mode && window->GetSafeHwnd()) window->PostMessage(syncPointerMessage);
}

void DxUserInput::syncPointer()
{
	if (!window->GetSafeHwnd() || ::GetFocus()!=window->GetSafeHwnd()) {unlockPointer();return;}
	RBX::DataModel::Lock guard(model);
	bool firstPerson=model->getWorkspace()->getCamera()->isFirstPersonCamera();
	if (playMenu.open() || (!draggingRight && !firstPerson)) {unlockPointer();return;}
	CPoint point=rightAnchor;
	if (firstPerson) {CRect area;window->GetClientRect(area);point=area.CenterPoint();}
	lockPointer(point);
}

void DxUserInput::lockPointer(CPoint point)
{
	if (::GetFocus()!=window->GetSafeHwnd()) return;
	CPoint screen=point;
	window->ClientToScreen(&screen);
	if (pointerLocked && screen==anchor) return;
	if (!pointerLocked) {
		::GetCursorPos(&restorePoint);
		RAWINPUTDEVICE mouse={1,2,0,window->GetSafeHwnd()};
		rawMouse=RegisterRawInputDevices(&mouse,1,sizeof(mouse))!=FALSE;
		haveAbsolute=false;
		lastRawMotion=rawMouse?GetTickCount():0;
	}
	anchor=screen;
	CRect bounds;
	window->GetClientRect(bounds);
	window->ClientToScreen(bounds);
	if (!bounds.IsRectEmpty()) ClipCursor(&bounds);
	SetCursorPos(anchor.x,anchor.y);
	pointerLocked=true;
	SetCursor(LoadCursor(NULL,IDC_ARROW));
}

void DxUserInput::unlockPointer()
{
	if (!pointerLocked) return;
	pointerLocked=false;
	ClipCursor(NULL);
	if (rawMouse) {
		RAWINPUTDEVICE mouse={1,2,RIDEV_REMOVE,NULL};
		RegisterRawInputDevices(&mouse,1,sizeof(mouse));
		rawMouse=false;
	}
	if (::GetFocus()==window->GetSafeHwnd()) SetCursorPos(restorePoint.x,restorePoint.y);
	SetCursor(LoadCursor(NULL,IDC_ARROW));
}

void DxUserInput::orbit(long dx,long dy)
{
	if (!dx && !dy) return;
	model->getWorkspace()->onWrapMouse(G3D::Vector2((float)dx,(float)dy));
	mouseEvent(RBX::UIEvent::MOUSE_DELTA,CPoint(dx,dy));
}

bool DxUserInput::applyCursor()
{
	CPoint cursorAt;::GetCursorPos(&cursorAt);window->ScreenToClient(&cursorAt);
	if (playMenu.open() || (!pointerLocked && playMenu.hand(cursorAt))) {SetCursor(LoadCursor(NULL,playMenu.hand(cursorAt)?IDC_HAND:IDC_ARROW));return true;}
	if (pointerLocked) {SetCursor(LoadCursor(NULL,IDC_ARROW)); return true;}
	RBX::DataModel::Lock guard(model);
	RBX::MouseCommand* tool=model->getWorkspace()->getCurrentMouseCommand();
	std::string name=tool ? tool->getCursorId().toString() : "";
	size_t slash=name.find_last_of("/\\");
	if (slash!=std::string::npos) name.erase(0,slash+1);
	if (name.size()>4 && name.substr(name.size()-4)==".png") name.erase(name.size()-4);
	HCURSOR cursor=NULL;
	if (model->cursorOverGui() && !draggingLeft) cursor=LoadCursor(NULL,IDC_HAND);
	else if (name=="DragCursor" || name=="GrabCursor" || name=="GrabRotateCursor")
		cursor=LoadCursor(NULL,draggingLeft?IDC_SIZEALL:IDC_HAND);
	else if (name=="ClickCursor" || name=="ClickDetectorCursor" || name=="PointingHand" || name=="GunCursor" || (tool && tool->getName().name=="ToolMouseCommand"))
		cursor=LoadCursor(NULL,IDC_HAND);
	SetCursor(cursor ? cursor : LoadCursor(NULL,IDC_ARROW));
	return true;
}

void DxUserInput::mouseEvent(RBX::UIEvent::EventType type, CPoint p)
{
	CRect rect;
	window->GetClientRect(&rect);
	model->processGui(RBX::UIEvent(this, type, G3D::Vector2int16(p.x,p.y),
		G3D::Vector2int16(rect.Width(),rect.Height())));
}

void DxUserInput::FUN_0046cbc0(UINT message, int wParam, LPARAM lParam)
{
	RBX::DataModel::Lock guard(model);
	bool wasOpen=playMenu.open();
	if (playMenu.input(window,model.get(),message,wParam,lParam)) {
		if (!wasOpen && playMenu.open()) FUN_0046be50(false);
		if (wasOpen!=playMenu.open()) syncPointer();
		applyCursor();return;
	}
	if(message==WM_KEYDOWN && wParam==VK_SPACE && !(lParam&(1L<<30)))ClassicNetwork::jump(model.get());
	if (message==WM_LBUTTONDOWN){CRect r;window->GetClientRect(r);ClassicGame::activateTool(model.get(),true,GET_X_LPARAM(lParam),GET_Y_LPARAM(lParam),r.Width(),r.Height());}
	if (message == WM_KEYDOWN || message == WM_KEYUP || message == WM_SYSKEYDOWN || message == WM_SYSKEYUP) {
		DWORD scan = ((lParam >> 16) & 0x7f) | ((lParam & (1L<<24)) ? 0x80 : 0);
		SDLKey key = keyFromScanCode(scan);
		if (key == SDLK_UNKNOWN) return;
		bool down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
		setKeyState(key, down);
		int mods = (shiftKeyDown() ? KMOD_SHIFT : 0) | (ctrlKeyDown() ? KMOD_CTRL : 0) | (altKeyDown() ? KMOD_ALT : 0);
		model->processGui(RBX::UIEvent(this, down ? RBX::UIEvent::KEY_DOWN : RBX::UIEvent::KEY_UP,
			key, static_cast<SDLMod>(mods)));
		return;
	}
	CPoint p(GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam));
	switch (message) {
	case WM_INPUT: {
		// Some input drivers return a padded packet under WOW64. Read the actual
		// length instead of requiring an exact sizeof(RAWINPUT) match.
		union { RAWINPUT input; BYTE buffer[256]; } packet;
		UINT size=sizeof(packet);
		if (!pointerLocked || !rawMouse) break;
		UINT count=GetRawInputData((HRAWINPUT)lParam,RID_INPUT,&packet,&size,sizeof(RAWINPUTHEADER));
		if (count==(UINT)-1 || count<sizeof(RAWINPUTHEADER)+sizeof(RAWMOUSE) || packet.input.header.dwType!=RIM_TYPEMOUSE) break;
		const RAWMOUSE& mouse=packet.input.data.mouse;
		if (mouse.usFlags&MOUSE_MOVE_ABSOLUTE) {
			CPoint pos(MulDiv(mouse.lLastX,GetSystemMetrics(SM_CXVIRTUALSCREEN),65535),MulDiv(mouse.lLastY,GetSystemMetrics(SM_CYVIRTUALSCREEN),65535));
			if (haveAbsolute && pos!=absoluteMouse) {lastRawMotion=GetTickCount();orbit(pos.x-absoluteMouse.x,pos.y-absoluteMouse.y);}
			absoluteMouse=pos;haveAbsolute=true;
		} else if (mouse.lLastX || mouse.lLastY) {
			lastRawMotion=GetTickCount();orbit(mouse.lLastX,mouse.lLastY);
		}
		break;
	}
	case WM_MOUSEWHEEL:
		window->ScreenToClient(&p);
		wheelRemainder += GET_WHEEL_DELTA_WPARAM(wParam);
		while (abs(wheelRemainder) >= WHEEL_DELTA) {
			const bool forward = wheelRemainder > 0;
			wheelRemainder += forward ? -WHEEL_DELTA : WHEEL_DELTA;
			mouseEvent(forward ? RBX::UIEvent::MOUSE_WHEEL_FORWARD : RBX::UIEvent::MOUSE_WHEEL_BACKWARD, p);
		}
		break;
	case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK:
		draggingLeft = true; previous = p; window->SetCapture(); mouseEvent(RBX::UIEvent::MOUSE_LEFT_BUTTON_DOWN,p); applyCursor(); break;
	case WM_RBUTTONDOWN: case WM_RBUTTONDBLCLK:
		draggingRight = true; previous = rightAnchor = p; window->SetCapture(); syncPointer(); mouseEvent(RBX::UIEvent::MOUSE_RIGHT_BUTTON_DOWN,p); break;
	case WM_LBUTTONUP: case WM_RBUTTONUP:
		if (message == WM_LBUTTONUP) { draggingLeft = false; mouseEvent(RBX::UIEvent::MOUSE_LEFT_BUTTON_UP,p); }
		else { draggingRight = false; mouseEvent(RBX::UIEvent::MOUSE_RIGHT_BUTTON_UP,p); }
		if (!draggingLeft && !draggingRight && ::GetCapture()==window->GetSafeHwnd()) ::ReleaseCapture();
		syncPointer();
		applyCursor();
		break;
	case WM_MOUSEMOVE:
		if (pointerLocked) {
			CPoint screen;::GetCursorPos(&screen);
			if (screen!=anchor) {
				// Touchpads and remote desktops can stop reporting raw motion while a key is held.
				if (!lastRawMotion || GetTickCount()-lastRawMotion>75) orbit(screen.x-anchor.x,screen.y-anchor.y);
				SetCursorPos(anchor.x,anchor.y);
			}
			break;
		}
		previous = p;
		mouseEvent(RBX::UIEvent::MOUSE_MOVE,p);
		applyCursor();
		break;
	}
}
