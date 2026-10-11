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
