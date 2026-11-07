# EpikBlox client

Windows renders a local copy of the deployed website's HTML, CSS, JavaScript, fonts and images using bundled CEF/Chromium. WebView2 and its installer are no longer used. The production website presentation functions prepare the local pages, including shared navigation, themes and Recent Games. Account data, authentication, permissions, catalog transactions, friends and chat still use the existing online APIs. Updating bundled UI files requires a new app release.

Play opens the existing C/OpenGL renderer, Rust networking and Rapier simulation in the same app window. The interface is hidden and frozen during gameplay. Gameplay still connects directly to Render over a certificate-validated WebSocket, with direct HTTPS compatibility fallback; it does not use the Cloudflare gameplay relay.

Only the current first-party account cookie crosses the page/native bridge. Native remembered sessions use Windows DPAPI and retain the existing UserData location. Logout clears browser and native authentication. Account, moderation and Discord requirements remain enforced by the server.

The Windows download is Epikblox.zip. Extract it and open EpikBlox.exe. Uninstall.exe removes packaged files, remembered login, renderer caches, product registry entries and shortcuts. Its generated file list preserves unrelated files placed beside the app. Windows may retain its own system records. The stable launcher and app identity are retained for existing taskbar pins.

Build assets with npm ci, npm ci --prefix native-rust/asset-tools --ignore-scripts and node native-rust/prepare-assets.mjs. Windows additionally runs python native-rust/prepare-site.py, node native-rust/prepare-ui.mjs and node native-rust/prepare-ui-pages.mjs before Cargo. The pinned CEF archive and all downloaded UI resources are verified against their release hashes. Packaging requires NSIS and the Windows MSVC toolchain.

Checks cover native core behavior, two-player direct transports, collaborative editing, the real bundled page renderer with remote HTML/scripts disabled, sign-in across restart, logout, packaging and complete uninstall while preserving unrelated files. Linux retains the native diagnostic pages. Some special gameplay tools and uploaded character packages remain incomplete in this native preview.
