# EpikBlox 0.3.6 — single-window client

This update rewrites input, frame timing, camera control and listener ownership
in the installed gameplay runtime. Frame-clock code adapts Rook under Apache-2.0;
the source revision and license are included in engine/licenses/rook. Movement
and camera input no longer retain held keys after focus loss. Mouse sensitivity
is independent of window size. Arrow controls run inside the game frame.

The client uses the existing gameplay renderer and full game UI
inside the same Win32/WebView2 window used for browsing the current website.
Play, chat, inventory, menus, editor, and Leave stay in that window. Godot and
the separate C++ gameplay executable are not bundled or launched.

Gameplay uses WebGL, JavaScript and WebAssembly inside WebView2. Website
pages use HTML/CSS. Packaged gameplay is served from installed
files under the same HTTPS origin, retaining normal authenticated cookies and API
requests. Ordinary website gameplay stays disabled.

The game engine and UI come from desktop/build-engine.mjs, including the existing
click-to-move removal, right-drag fixes, original game menus, avatars, terrain,
tools, audio, editor and community-map logic. Terrain119 now provides common
normals across chunks, continuous material projection, matte ambientCG CC0 grass,
rock and sand maps, and original animated water in every terrain game and Build.
The supplied Poliigon 4585 pack was previewed privately and is excluded from
redistributed player-building assets pending permission covering that use.
Server protocol, authoritative damage,
moderation, account data, published maps and saved builds are unchanged.

The account check completes before gameplay/editor initialization. Logged-out
Play links resume after login. Website Play associations, Discord Rich Presence,
Settings update checks and automatic updates are preserved. Local resources
support bounded audio ranges and versioned cache validators. No generic file
access or cross-origin host API is exposed.

Build with build-integrated.py. The older build.py/native renderer source is
retained only as history and for development comparisons. The release installer
uses EpikBloxClient/versions/0.3.6 and preserves the existing UserData directory.
Updates after installation use the epikblox-files-v1 manifest. Unchanged files
are reused locally; changed files reuse verified 1 MiB chunks and download only
missing Brotli-compressed chunks. Downloads resume from verified cached chunks.
The new version is fully verified before current.ini is switched atomically.
UserData, the stable launcher, shortcuts, accounts and maps are preserved.
The historical native-cpp feed carries a small transition updater for 0.3.0–0.3.2,
using their already-installed runtime instead of downloading another full setup.
The website still serves the complete installer for first-time installation.

The app starts maximized, with the Windows title bar and taskbar available. F11 and the existing game Settings
button control the same native window state. Navigation preserves fullscreen,
maximization and window bounds; only a minimized window is restored on Play.
Leaving fullscreen restores the prior placement (maximized on first startup).

Build the app with build-integrated.py, then prepare the file update and legacy
bootstrap with scripts/prepare-client120-release.mjs. See qa/client120 for
validation. Linux tests and browser fixtures are approximations; they do not
prove Windows WebView2 behavior or two-player gameplay.
