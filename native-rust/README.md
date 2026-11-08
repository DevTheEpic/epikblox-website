# EpikBlox client

Windows renders a local copy of the deployed website's HTML, CSS, JavaScript, fonts and images using bundled CEF/Chromium. WebView2 and its installer are no longer used. The production website presentation functions prepare the local pages, including shared navigation, themes and Recent Games. Account data, authentication, permissions, catalog transactions, friends and chat still use the existing online APIs. Updating bundled UI files requires a new app release.

Play opens the existing C/OpenGL renderer, Rust networking and Rapier simulation in the same app window. The interface is hidden and frozen during gameplay. Gameplay still connects directly to Render over a certificate-validated WebSocket, with direct HTTPS compatibility fallback; it does not use the Cloudflare gameplay relay.

Only the current first-party account cookie crosses the page/native bridge. Native remembered sessions use Windows DPAPI and retain the existing UserData location. Logout clears browser and native authentication. Account, moderation and Discord requirements remain enforced by the server.

The Windows download is Epikblox.zip. Extract it and open EpikBlox.exe. Uninstall.exe removes packaged files, remembered login, renderer caches, product registry entries and shortcuts. Its generated file list preserves unrelated files placed beside the app. Windows may retain its own system records. The stable launcher and app identity are retained for existing taskbar pins.

Build assets with npm ci, npm ci --prefix native-rust/asset-tools --ignore-scripts and node native-rust/prepare-assets.mjs. Windows additionally runs python native-rust/prepare-site.py, node native-rust/prepare-ui.mjs and node native-rust/prepare-ui-pages.mjs before Cargo. The pinned CEF archive and all downloaded UI resources are verified against their release hashes. Packaging requires NSIS and the Windows MSVC toolchain.

Checks cover native core behavior, two-player direct transports, collaborative editing, the real bundled page renderer with remote HTML/scripts disabled, sign-in across restart, logout, packaging and complete uninstall while preserving unrelated files. Linux retains the native diagnostic pages. Some special gameplay tools and uploaded character packages remain incomplete in this native preview.

## Capture a frozen picture

1. From the extracted Windows bundle, open either EpikBlox.exe or UserData/EpikBloxStudio.exe. Join the game or press Play in Studio.
2. If the picture stops changing, try moving and rotating the camera for ten seconds. Note whether sound continues and whether minimizing and restoring the window changes the picture.
3. Open UserData/Profile/Diagnostics in File Explorer. Copy the most recently modified Player-NN.log or Studio-NN.log. Include the matching NN.previous.log if present. Copy just the logs. The parent Profile folder also holds your encrypted sign-in.
4. Reproduce in the other app if possible and send its most recent logs too. Include the approximate time, map, Windows display scaling and which outfit pieces appeared.

A custom `--data-dir` places Diagnostics directly in the selected directory. Each log starts with its run ID and UTC start time. Two-second summaries count polled inputs, simulated and moving ticks, network world packets, audio mixer frames and completed presents. The watchdog runs on another thread and records the last completed frame and stage after a three-second gap. A GPU fence completion reports driver progress. Verifying what appeared on screen also requires comparing visible frames. Eight rolling slots per app keep up to 512 KiB each of current and previous records.
