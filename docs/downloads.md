# Desktop downloads

`/download` contains Windows, Mac, and Linux sections. Only Windows is available.
The Windows link downloads `/download/Epikblox.exe` directly, with attachment headers.

`npm run build` builds the site, packages the desktop client, and splits the EXE into
24 MiB immutable static assets. The edge route streams those assets in sequence
without buffering the executable or involving the database. HEAD and byte-range
requests support file size checks and resumed downloads. A failed package build
stops deployment instead of publishing a broken download.

For local verification with an already-built installer:

    EPIKBLOX_WINDOWS_EXE=/absolute/path/Epikblox.exe npm run build

The generated `dist/download/windows.json` records the installer size and SHA-256.
No binaries or installer fragments are committed to git. The desktop app is
currently unsigned; Windows execution and authenticated multiplayer still need
verification on Windows hardware.

Artwork: the PNG buttons were rasterized at 2x resolution using Microsoft Comic
Sans MS Bold from the corefonts Comic Sans package (comic32.exe), distributed at
https://downloads.sourceforge.net/corefonts/comic32.exe. The font file is not
redistributed. Buttons use yellow #ffdf00, black text, and a 3px black border at
normal display size. Apple and Linux SVG silhouettes come from Simple Icons
16.11.0 (https://github.com/simple-icons/simple-icons, CC0); the Windows mark uses
four flat blue squares. These marks identify the supported operating systems.

## Installed client and Android release (October 11, 2026)

Windows now uses an NSIS installer with bundled site pages and electron-updater.
The immutable EXE URL, byte-range streaming and update checksums are generated
together; never publish a YAML feed independently of its matching executable.
`/download/latest.yml` and `/download/windows.json` must not be cached.
The previous portable app must be replaced manually once to gain updates.

Android's online edition is available at `/download/Epikblox.apk`. It is a
hardware-accelerated Android WebView client for the live mobile website, not an
Electron port. It uses the original Android release signing certificate and
versionCode 2. Page improvements become available online immediately. Changing
the native shell requires another signed APK installation. The private signing
backup remains separate from the repository and public download files.

The four download buttons are raster PNGs using the website's EpikFont. The
Android logo is from Simple Icons 16.11.0 (CC0), matching the existing icons.

## Native Windows 0.4.2 (November 7, 2026)

The public Windows download now installs the Rust/C native player. Website pages
load inside the app; gameplay, rendering and multiplayer run in the native player.
The installer and portable ZIP passed Windows join, restart, logout and installation
checks before publication. Closing the app preserves sign-in.

`/download/` and its essential page resources are served directly as Static Assets.
The installer is smaller than the per-file limit, so the public installer and
portable ZIP also download directly without using the account/API Worker.
`/download/windows.json` records the current native release, immutable installer,
portable ZIP and checksums. The historical Electron updater feed is pinned to its
matching immutable installer; older C++ component feeds remain separate.

Prepare the verified files with `node scripts/prepare-native042-release.mjs FILE_DIR`
after placing the previous Windows manifest/feed alongside the three release files.
Upload the staged content before committing the new asset baseline. Binaries stay
out of git. The website's normal asset build preserves the uploaded release.

## Native Windows 0.4.4

The Windows button downloads one file named `Epikblox.zip`, containing the native
player, bundled CEF/Chromium, local website pages and `Uninstall.exe`. Extract all
files before opening `EpikBlox.exe`. There is no separate Portable ZIP option.
The embedded UI and public page use the same download controls.

The normal browser download assembles verified, immutable static chunks without
calling the account Worker. `/download/Epikblox.zip` provides a streamed fallback.
`/download/bundle.json` records the ZIP and chunk hashes; old installer update
feeds remain pinned to their matching EXEs. Stage the verified ZIP with
`node scripts/prepare-native-bundle.mjs 0.4.4 FILE_DIR`, upload its assets, then
commit the new baseline and download page.

The uninstaller removes packaged files, the saved login, browser cache, app
registry entries and product shortcuts. It preserves unrelated files in the
extraction folder. Windows can retain its own system records.

## Native Windows 0.4.5

The ZIP top level now contains only `EpikBlox.exe`, `Uninstall.exe` and
`UserData/`. The static launcher starts `UserData/Runtime/EpikBlox.exe`; required
DLLs, local website pages, assets and licenses remain inside Runtime. Remembered
login and the browser profile live in `UserData/Profile`. The launcher imports
the previous encrypted session once and never restores it again after logout.

Confirmed guests go to `/signup` when opening protected app pages or after an
idle session check. Login, recovery and policy pages remain accessible. API
HTML errors retain their failed HTTP status and display a clear message rather
than a JSON parser error. Outages preserve remembered login and do not become
empty catalog/search/community success results. Data still requires a working
account/API backend.

## Native Windows 0.4.7

The launcher accepts its production `UserData/Profile` directory. Packaged
Windows startup now runs against the production origin as well as the isolated
login, join, restart, logout and uninstall checks.

The app uses the existing Render server for MongoDB-backed accounts, catalog,
search, community games and gameplay metadata. It reuses the existing `epikblox`
database and account/session formats. Database credentials remain on Render;
local pages, login forms and trusted public-site links stay inside the app.

Queued game packets receive a bounded frame budget and collision queries update
only after collision changes. Partial avatar asset failures retain valid clothing
and retry. Native stud lighting uses the existing normal atlas, with filtered
textures and high DPI output. The native game HUD includes chat, player list,
backpack, tool selection and health, with F10 visibility controls.
