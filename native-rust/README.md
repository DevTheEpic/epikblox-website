# EpikBlox native client

C handles the window, OpenGL renderer, Windows Raw Input and audio. Rust handles accounts, pages, gameplay, networking and Rapier movement. The executable does not load HTML, JavaScript, Node, Electron or WebView2.

Run `node native-rust/prepare-assets.mjs`, then `cargo run --locked --manifest-path native-rust/Cargo.toml`. CMake, a C compiler and libclang are required. Linux needs the development packages listed in the native workflow; Windows uses MSVC, LLVM and the Windows SDK. Asset sizes and SHA-256 hashes are checked before launch.

Home, Games, game details and servers, profiles, friends, catalog purchases, inventory, avatar customization, account settings and private chat use the existing account service. Layout, typography, monochrome colors, logo and thumbnails follow the website. Discord linking currently opens the existing account page in the system browser, then Refresh updates the native account. The backend binds OAuth callbacks to the browser login, so native OAuth handoff remains incomplete. Other supported pages render in the native window.

The R6 renderer uses the existing meshes, animation clips, faces, clothing and accessory models. The avatar preview supports dragging, zoom and a 2D toggle. Gameplay uses the existing maps, protocol 13 tickets, authoritative movement, equipment and filtered chat. C audio plays movement and game effects with distance and stereo positioning.

Build joins the existing multiplayer editing rooms. Brick selection, transforms, adding and deleting bricks, conflict-checked edits, undo/redo, terrain generation, invitations and publishing use the existing backend. Publishing captures a native map thumbnail. Server Build updates replace both the rendered map and collision world.

`--offline=private-lab` runs the local movement map; `--offline=crossroads` runs the bundled Crossroads map. Offline sessions are labeled and do not create accounts or remote players. Normal Play requires the account and multiplayer services.

Right-click clips the visible Windows cursor at its current position while Raw Input turns the camera. Release, focus loss, minimization and disposal release the clip. Camera turns never hide the cursor. The Windows workflow checks visibility, clipping, accumulated motion, release and focus inhibition, then checks the installed executable.

The 0.4.0 installer retains the stable launcher, protocol association, app identity and UserData directory. The workflow produces an installer, a portable ZIP and checksums, verifies every packaged asset, and tests installation without replacing UserData. It also runs native unit tests, two-player gameplay and collaborative Build checks, and rendered page/editor checks against isolated account fixtures.

This remains a native preview. Full visual parity, WebP faces, uploaded character packages, special tools such as boombox playback, creation/admin pages and manual Windows gameplay validation are still incomplete. The browser-based client remains separate from this native package.
