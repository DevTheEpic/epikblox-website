# EpikBlox client

Windows loads the live EpikBlox website at https://epikblox-website.justusguy421.workers.dev/home inside WebView2. Home, accounts, avatars, catalog, chat, settings and administration are the actual website pages. Website UI updates appear without copying or rebuilding those pages.

Play links are intercepted before a website game page loads. The existing C/OpenGL renderer, Rust networking and Rapier simulation run gameplay in the same app window. Leaving a game restores the website page. The hidden website view is suspended while playing. Native multiplayer, maps, movement, tools, R6 avatars and Build editing are retained.

The WebView2 cookie manager passes only the current first-party account cookie to the native player. Passwords and account tokens are never put into game links or command-line arguments. Sign-in persists in the website profile and Windows DPAPI storage across app restarts and updates. Website logout clears both sessions; the server still checks credentials, moderation, Discord linking and account permissions. The supported-client policy recognizes released Rust players.

The package includes the WebView2 loader and Microsoft-signed Evergreen bootstrapper for website pages. Gameplay does not use WebView2, JavaScript, Electron or streamed rendering. Offline tests run without the page renderer: `--offline=private-lab` and `--offline=crossroads`. Some special gameplay tools and uploaded character packages remain incomplete in this native preview.

Build with `npm ci`, `npm ci --prefix native-rust/asset-tools --ignore-scripts`, `node native-rust/prepare-assets.mjs` and `cargo build --release --locked --manifest-path native-rust/Cargo.toml`. Windows additionally runs `python native-rust/prepare-site.py` before packaging. MSVC, the Windows SDK, LLVM/libclang and CMake are required. The native workflow installs the required Linux development packages.

The 0.4.2 installer keeps the stable launcher, app identity and UserData directory. Checks cover the installed executable, encrypted cookie storage, supported-client ticket issuance, two-player multiplayer, collaborative editing, native UI diagnostics and a real WebView2-to-native game handoff. Website integration checks use public live website pages mounted beside isolated local account fixtures, then restart the process and test logout. Linux retains native page diagnostics for development; Windows defaults to the live website.
