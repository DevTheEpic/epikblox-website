# EpikBlox native client

C handles the window, OpenGL renderer, Windows Raw Input and audio. Rust handles accounts, pages, gameplay, networking and Rapier movement. The executable does not load HTML, JavaScript, Node, Electron or WebView2.

Run `npm ci`, `npm ci --prefix native-rust/asset-tools --ignore-scripts`, `node native-rust/prepare-assets.mjs`, then `cargo run --locked --manifest-path native-rust/Cargo.toml`. CMake, a C compiler and libclang are required. Linux needs the development packages listed in the native workflow; Windows uses MSVC, LLVM and the Windows SDK. Asset sizes and SHA-256 hashes are checked before launch. Resvg rasterizes the website's SVG icons during the build and is not included in the player.

Home, Games, game details and servers, profiles, friends, catalog purchases, inventory, avatar customization, account settings and private chat use the existing account service. The blue navigation bar, yellow logo, Source Sans Pro font, sidebar glyphs and Bobux icon follow the website. UI coordinates scale with Windows display settings; images retain their aspect ratio. Recent Games and search results have direct Play controls, and legacy community IDs resolve without waiting for the catalog. The chat dock can open and minimize over the current page.

Search, Create uploads and accessory fitting, and core admin account moderation use the existing APIs. Permissions remain enforced by the backend. BrickNews and parent guides display text extracted from the current website source. Downloads and Discord linking open the existing pages in the system browser; Refresh updates the native account after linking. The backend binds OAuth callbacks to the browser login, so native OAuth handoff remains incomplete.

The R6 renderer uses the existing meshes, animation clips, faces, clothing and accessory models. The avatar preview supports dragging, zoom and a 2D toggle. Gameplay uses the existing maps, protocol 13 tickets, authoritative movement, equipment and filtered chat. C audio plays movement and game effects with distance and stereo positioning.

Build joins the existing multiplayer editing rooms. Brick selection, transforms, adding and deleting bricks, conflict-checked edits, undo/redo, terrain generation, invitations and publishing use the existing backend. Publishing captures a native map thumbnail. Server Build updates replace both the rendered map and collision world.

`--offline=private-lab` runs the local movement map; `--offline=crossroads` runs the bundled Crossroads map. Offline sessions are labeled and do not create accounts or remote players. Normal Play requires the account and multiplayer services.

Right-click clips the visible Windows cursor at its current position while Raw Input turns the camera. Release, focus loss, minimization and disposal release the clip. Camera turns never hide the cursor. The Windows workflow checks visibility, clipping, accumulated motion, release and focus inhibition, then checks the installed executable.

The 0.4.1 installer retains the stable launcher, protocol association, app identity and UserData directory. The workflow produces an installer, a portable ZIP and checksums, verifies every packaged asset, and tests installation without replacing UserData. It also runs native unit tests, two-player gameplay and collaborative Build checks, and rendered page/editor checks against isolated account fixtures.

Signing in always saves the account session with Windows DPAPI. Restarting or updating restores it automatically. The account service converts that authenticated device session to a revocable persistent session; password resets and credential-version checks still apply. Log out removes the local saved session immediately and revokes the server token when reachable. Passwords are never saved. The Windows checks verify encrypted storage, restoring the cookie, and removing the saved file.

This remains a native preview. Full visual parity, uploaded character packages, special tools such as boombox playback, the complete admin moderation suite and manual Windows gameplay validation are still incomplete. PNG and WebP faces and clothing are decoded locally with bounded image sizes. The browser-based client remains separate from this native package. Automated joins use isolated accounts with the actual multiplayer ticket and transport handlers and server; they do not prove that a particular production account has completed Discord linking or can join every live server.
