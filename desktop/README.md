# Epikblox for Windows

The installed Windows x64 app bundles the website pages and game engine from
this repository. Navigation, styles, fonts, UI, maps and static assets load from
the installed app. It does not fetch website HTML or executable page scripts.
Community game pages use the repository's page template plus live JSON data.
Accounts, moderation, friends, clothing, player creations and multiplayer still
use the real HTTPS APIs and game server. This is not an offline multiplayer app.

## Build and update

Run `npm ci` at the repository root, then `npm run build`. The build creates an
NSIS installer at `desktop/release-final/Epikblox.exe` and prepares the website's
download assets and `latest.yml` update feed. The version is derived from the
commit timestamp so a newly published commit has a newer app version.

Users of the old portable app need to download and install this release once.
Thereafter the installed app checks immediately in a startup update screen,
downloads updates automatically, verifies the SHA-512 digest supplied over HTTPS,
and installs before opening Home. Download progress is visible. The user can
explicitly open the current version; an offline/stalled check also falls back
after 20 seconds without progress (with a three-minute overall startup limit).
A downloaded update installs automatically outside Play/Build or on app quit;
checks continue every 15 minutes. An update failure cannot trap the app on its
startup screen. Downgrades and differential downloads are off.
Updates use an immutable hash-specific download URL. The installer is unsigned;
a production Authenticode certificate can be configured separately.

The app retains a persistent account cookie partition across updates. The
renderer is sandboxed, has no Node bridge, and cannot access arbitrary files.
Only HTTP/HTTPS external links are opened; custom executable schemes are denied.

## Verification

`npm test --prefix desktop` exercises page/API routing, byte ranges, traversal
protection, camera-bound checks, updater failures and safe update timing.
The repository's cursor/capture tests cover native pointer movement, tool cursor
selection during shift lock and screenshot/video overlays. The build was also
checked in Chromium at desktop, tablet and phone sizes. Windows installation,
real GPU performance and live authenticated play require an actual Windows
machine; Linux packaging and simulated updater tests do not prove those flows.

On Linux, `build-windows.cjs` uses electron-builder's own `UninstallerReader`
(the parser used by its macOS path) to extract the generated NSIS uninstaller.
The builder is pinned to 26.15.3; compilation fails if extraction is invalid.
This avoids requiring Wine or running a Windows executable on the build host.
