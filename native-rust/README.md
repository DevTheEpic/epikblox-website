# EpikBlox native client

C owns the window, OpenGL drawing and Windows Raw Input. Rust owns accounts, game state, networking and Rapier movement. The executable does not load HTML, JavaScript, Node, Electron or WebView2.

Build assets with `node native-rust/prepare-assets.mjs`, then run `cargo run --manifest-path native-rust/Cargo.toml`. CMake, a C compiler and libclang are required. On Linux, install the X11, OpenGL, ALSA and udev development packages used in the native workflow. Windows builds use MSVC and LLVM.

`--offline=private-lab` runs the local movement map. `--offline=crossroads` runs the bundled Crossroads map. Offline sessions are labeled in the game window and do not create accounts or simulated remote players. Normal Play uses existing EpikBlox accounts, protocol 13 tickets and the authenticated game transport. Community maps are fetched at their published revision.

Right-click uses raw relative mouse input and clips the visible Windows cursor to the click position. Release, focus loss and window disposal release the clip. The code never hides the cursor for a camera turn.

The native game browser uses the website’s monochrome palette, logo, font and game images. Its layout is being matched to the website; full visual and page parity is not complete. The full native editor, clothing/accessory renderer, account pages and spatial audio are still being ported. The website remains available in the normal browser. Version 0.4.0 is a native preview until those features and manual Windows gameplay checks pass.
