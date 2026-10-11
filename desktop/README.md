# Epikblox for Windows

Portable Windows x64 app. Website pages are fetched from the real Epikblox website. Official and community game documents, engine modules, physics, maps, textures, tools, sounds and UI are bundled. Accounts, multiplayer tickets, community maps, clothing and player data use the existing authenticated service.

The renderer stays sandboxed without Node integration. The persistent browser session owns login cookies; there is no password or cookie export bridge. External navigation allows ordinary web URLs only.

Build from the repository root:

```sh
npm ci
npm run build
npm ci --prefix desktop
npm run prepare:engine --prefix desktop
npm test --prefix desktop
npm run dist:win --prefix desktop
```

Output: `desktop/release-final/Epikblox.exe`. It runs without an administrator installation and stores its browser profile in the user's application-data folder.

The app-only engine build shares the Three runtime with dynamically loaded UI, reuses camera-check scratch objects, caps automatic high-DPI rendering at 1.5 device pixels per CSS pixel and adjusts resolution during sustained slow frames. Multiplayer simulation and server authority are retained. Performance gains depend on hardware; the Windows runtime still needs end-to-end testing on a Windows PC. The executable is unsigned.
