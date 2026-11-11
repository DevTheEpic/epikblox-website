#ifndef EPIKBLOX_CLASSIC_PLAYER_WINDOW_H
#define EPIKBLOX_CLASSIC_PLAYER_WINDOW_H
namespace PlayerWindow {
enum { Lobby=1, Loading, Online, Local, Return, Terrain, Fullscreen, Error, Notice };
const UINT Play=WM_APP+137, Leave=WM_APP+138, Back=WM_APP+139, Retry=WM_APP+146, Disconnected=WM_APP+147, ReopenLobby=WM_APP+148;
}
#endif
