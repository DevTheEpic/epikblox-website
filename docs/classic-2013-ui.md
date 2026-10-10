# Classic in-game interface

The game and multiplayer Build share the same HUD. Browser module revision: build-42.

## Sources

The layout, dimensions, button wording and interactions are adapted from Roblox's original Core-Scripts, earliest official snapshot `c5634e6bc762c4e25815982a6e4a4c367013f743` (April 2014, retaining the textured 2013 interface):

- `CoreScripts/ChatScript.lua`: 500×120 desktop chat history, 20px bottom chat input, 45-second fade and cascading Super Safe Chat.
- `CoreScripts/PlayerListScript.lua`: original player list art, score rows, expansion, minimization, dragging and player actions.
- `CoreScripts/Settings.lua`: game menu, settings, help, screenshots, recording, reporting, leaving and local developer console.
- `CoreScripts/NotificationScript.lua` and `PopupScript.lua`: friend notifications and confirmation prompts.
- `CoreScripts/TouchControls.lua`: original touch sheet rectangles and thumbstick/jump controls.
- `CoreScripts/BackpackScripts/BackpackBuilder.lua`: original inventory images and loadout fade.

Original image bytes, source URLs and SHA-256 hashes are recorded in `epikblox-blank/public/assets/ui-2013/sources.json`. Most additional camera, bubble, menu and mouse-lock images come from the preserved November 14, 2013 Roblox Studio client at archive.roblonium.com. The legacy touch sheet is preserved in MaximumADHD/Roblox-Client-Tracker. No generated artwork is used.

The Safe Chat button uses the original blue bubble texture from MaximumADHD/Roblox-2008-Client, also matching the old bubble treatment. The exact numbered asset used by ChatScript (97080365) is no longer publicly downloadable; this fallback is documented, rather than described as a byte-identical recovery.

## Connected behavior

- MENU is a clearly readable, larger text button using the original dark hover artwork. Escape opens/closes the menu. Reset stays removed as specifically requested.
- MENU clears held controls but physics and multiplayer input acknowledgements continue. It does not freeze the character in midair.
- Chat works through both WebSocket and HTTPS, in games and shared Build. Both transports now supply message subscriptions with consistent connection identity. Messages continue arriving while MENU is open. Text is rendered as text, and the existing authoritative chat filter and cooldown remain active.
- Super Safe Chat retains server-approved phrase IDs. Cascades support mouse, touch, keyboard navigation, long-menu scrolling and narrow screens.
- Chat history is clipped to its scrolling area and retained visibly for three minutes (up to 100 messages), without the former 45-second fade. The desktop input is increased from 20px to 28px, with MENU, inventory, health and camera controls moved above it in games and Build. Bubbles expire and are hidden behind the camera or outside the view.
- Player-list minimization uses the unmodified double-chevron images 94692731 (expand) and 94825585 (collapse), including when dragging the list open. Existing friend actions, report submission, health artwork and backpack behavior remain connected. Friend request notifications reuse the existing background friend read and use the real API for Accept/Decline.
- Volume, automatic/manual graphics quality, mouse lock, touch movement and capture preferences persist locally. Manual quality actually changes render resolution and shadow range; F10/Shift+F10 adjusts it.
- Camera zoom/tilt buttons, I/O zoom keys and Shift mouse lock operate the real game camera. Mouse lock uses browser pointer lock, follows camera-facing movement, offsets the third-person camera and releases on menu, death, blur or disconnection.
- Cursors use embedded, unmodified Roblox PNG bytes, so hovering buttons/text and slow or proxied image loading cannot replace them with an operating-system cursor. Right-click camera rotation draws the current cursor at its original click position while browser pointer lock supplies movement. Shift lock and first person draw Roblox's `MouseLockedCursor.png` at the center. Release, Escape, blur and denied/late pointer-lock approval clear the temporary cursor state.
- Remote overhead names use outlined white Arial text (team color in team games) and a compact rectangular green health bar that remains visible at full health, with red lost health. Labels follow head height, stay a consistent readable screen size, respect depth and hide on death or out of range. This is a browser recreation of the old engine-rendered display, not recovered CoreGui artwork.
- F1 opens Help; F9 opens/closes the local console. It contains real client messages, errors, connection state and renderer statistics with filters, clearing, dragging and resizing.
- Screenshot and Record Video copy the game canvas at the end of its real render frame, after first-person tools, so WebGL buffer clearing cannot produce a blank capture. No screen-sharing or microphone permission is requested. PNG screenshots and 30fps video include the interface; recordings mix game audio from the existing master gain. Downloads remain local. Video uses a separate canvas capped at 1280×720 and the existing 10-minute/128MiB limits.
- Interface capture loads html2canvas 1.4.1 only on demand. It excludes WebGL, media and iframes, caches unchanged HUD layouts and bounds overlay refresh work separately from the game frame rate. If overlay capture fails, a visible notice explains that only the game view can be saved.
- The stop-recording control uses the unmodified RecordStop.png from the preserved December 2012 client, displayed at the 59×27 dimensions specified by the original Settings.lua. It sits in the top-right corner; the player list shifts below it while recording. F12 toggles recording and PrintScreen requests a screenshot when those keys reach the page. The user's existing Save/Discard preference still applies.
- The in-game Admin button is removed for everyone. Authorized F2 admin access remains. Chat no longer adds owner/co-owner role tags; player-list badges, friendship icons and role information are preserved.
- `engine.hud.promptPurchase(itemId)` shows the classic confirmation flow for the built-in catalog and performs the actual account-scoped purchase only after Buy/Take Free. The server remains authoritative for ownership and price.
- `engine.hud.message(title,text)` exposes a plain-text modal message for game UI. Existing map hints, spawn protection, loading and reconnect screens remain connected.

## Browser and product differences

Roblox-only Robux/Tickets/Builders Club purchasing, native Roblox recording encoders, Roblox server consoles, native Studio controls, platform dialogs and Roblox's original privileged developer commands are not simulated. The server-console tab is visibly unavailable and explains that logs live in the hosting dashboard. EpikBlox uses its own account permissions, friends, moderation and catalog APIs.

The original cursor images come from MaximumADHD/Roblox-2008-Client and the retained Roblox-Client-Tracker MouseLockedCursor, as listed in the source manifest. The current retained MouseLockedCursor is verified original Roblox artwork, but is not claimed to be recovered from the November 2013 archive.

The user's chosen health artwork and removed Reset action deliberately take precedence over a blanket historical replica. Touch hit targets are larger where needed, and the desktop bottom input moves beneath the chat history on touch devices. The game loading view remains above the map while it builds, as previously requested.

## Verification

JSDOM interaction tests cover chat and safe-chat routing through the real server handlers, typed text safety, receiving during MENU, settings, camera lock, direct game capture, late-frame screenshots, game-audio cleanup, stop/save behavior, real friendship acceptance and real catalog purchase confirmation. Transport tests cover WebSocket/HTTPS message subscriptions. Existing real Rapier movement-delay tests, MENU/gravity tests, Build UI tests and the real local multiplayer-server integration test pass. Image hashes and local UI paths are checked. Actual browser GPU rendering and MediaRecorder codec output require a supported interactive browser and were not visually exercised in this environment; the capture lifecycle tests use browser API doubles.

Build-41 focused verification: 39 tests passed, including actual camera movement under a frozen visible cursor, centered mouse lock, release/denial/late approval cleanup, embedded PNG integrity, nameplate projection and disposal, chat retention/containment, original player-list arrows, Build controls, real Rapier movement and loading handoff. A broader legacy `game-ui-oct6` test still has an unrelated stale ratings expectation that omits the existing `likes`/`dislikes` fields.

Build-42 focused verification: 41 tests passed, covering direct capture without sharing/microphone APIs, the actual end-of-frame hook, screenshots during recording, original Stop artwork, repeated record/stop/save cycles, encoder failure, HUD failure, exit cleanup, audio branch cleanup, MENU shortcuts, removed chat tags/admin button, and retained player-list icons. Site build and Worker dry-run packaging pass.
