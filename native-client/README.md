# Retired implementation — historical source only

The active client is `native-desktop/`, released as 0.3.0 in release117. Do not
build or execute this Godot implementation. New sessions from it are retired;
the existing update feed now carries a native migration installer. Website Play
opens the C++ client after installation. Accounts, maps and historical source
are preserved. See `release117-metadata.json` and `native-desktop/README.md`.

The notes below are historical and are not current build instructions.

---

> Historical Godot port, not the new renderer. The live release is still 0.2.0;
> later local 0.2.1/0.2.2 edits were not published. The user rejected this port's
> simplified design. See `native-desktop/README.md` and `release116-metadata.json`
> for the C++ renderer checkpoint. It has no online gameplay yet and must not be
> promoted as a complete replacement. Earlier readiness/download statements below
> describe historical stages and are not current release authorization.

# EpikBlox Native 0.2.1

The new client uses Godot 4.7.2 with the native OpenGL Compatibility renderer, GDScript, and Godot Control widgets. It contains no Electron, Chromium, browser view, Three.js runtime, or CSS UI. The existing published client remains the stable release until native feature parity and real multiplayer playtests pass.

## Download and measured size

[Download the native Windows checkpoint](https://epikblox-website.justusguy421.workers.dev/download/Epikblox-494e2e0f4c1fa1fbe0b1d5c40321e6f851eae909160792b981804e01f6359797.exe). Installer: **29,643,010 bytes (29.6 MB)**, compared with **190,381,870 bytes** for the stable Electron installer: **84.43% fewer download bytes**. The native game pack is **4,014,932 bytes (4.0 MB)** and routine updates can reuse the installed engine.

The complete published installer downloaded in **4.635 seconds** during verification in this environment. This is one network measurement, not a guarantee for other connections. All published component chunks and the assembled installer matched their expected SHA-256 hashes. The native updater reported version 0.1.0 as current.

## Implemented

- Native Windows installer, launcher, engine, and separate game pack. The installer uses `EpikBloxNative`, owns the `epikblox://` association, and replaces the standard EpikBlox shortcuts. Former Electron files and local data are retained for rollback; no account or world migration runs.
- Existing account sign-in and optional two-factor code through the current authenticated backend. Passwords and session cookies remain in process memory. Signup, recovery, moderation, saved data, and the production database are unchanged.
- All eight bundled games and the existing public community-game catalog. Community maps load by place ID and revision; joins request the existing short-lived server-signed ticket. No position-based client trust was added.
- Existing EpikBlox avatar geometry, three existing tool models, user-provided grass/rock/sand/water textures, shared day/night sky, and centered E studs/inlets. No new media was imported from Roblox client/revival code.
- Batched map rendering, collision geometry, terrain triangles matching the server heightfield, clipped shoreline water, waves, underwater tint, native camera collision, normalized movement, jumping, ladder detection, and focus-aware input. Click-to-move is absent.
- Private development map with a baseplate, seams, stairs, four slope angles, narrow platform, walls/corner, low ceiling, ladder, moving platform, and loose cube. It is local-only and replaces no published game.
- Local movement prediction, acknowledgement/revision tracking, bounded correction, remote-avatar interpolation, server-driven world parts, chat, and the first three tool equip/use commands. The server's current Rapier physics, cooldowns, and damage validation remain authoritative.
- Secure WebSocket connection with an HTTPS relay fallback for unsuccessful initial connections. Relay retries reuse the same sequence/body. A later lost session provides an explicit rejoin action.
- Native loading/settings screens using the site's Source Sans Pro typeface and black/white palette. Native game details use the same visual palette; the existing website remains the complete source for ratings, servers, creator details, and account management.
- Automatic update checks at startup and every 15 minutes, plus a Settings button. On a newer native version, a separate native updater process opens and the main client exits. Components download in verified chunks; completed chunks survive a failed attempt. An unchanged installed engine is reused. Only verified files activate a new version, and activation/launch failure preserves or restores the previous version.

## How the existing implementation was traced

The port follows `src/multiplayer.js` for account-authorized game tickets, `multiplayer-server/server.js` for protocol 13 join/world/input messages, `multiplayer-server/physics.js` for feet-position snapshots and movement settings, `multiplayer-server/combat.js` for server-authorized tools, `multiplayer-server/terrain-shape.js` for terrain triangulation, `multiplayer-server/ladders.js` for rung detection, and `src/community-games.js` for public maps and their revisions.

Native input is read on the local physics tick. Camera rotation follows mouse events immediately. Movement is simulated locally, then input frames are batched for the existing server. Acknowledgements prune pending input; respawn/revision changes reset prediction. Server positions correct the predicted collider, and remote snapshots are interpolated. Chat/menu focus suppresses movement and tool input. Right-button release and focus loss release capture.

Movement settings live in `native-client/scripts/movement.gd`. Walk speed 16, gravity 196.2, capsule radius 0.85, height 6, and baseline jump settings came from the current EpikBlox server. These are not claimed measurements of Roblox. Native Godot collision/prediction is a new implementation and is not claimed to be identical to the server's Rapier movement.

## Validation performed

- Godot imports and release-pack export succeed.
- Native smoke checks cover semantic versions/downgrades, invalid update paths and lengths, duplicate components, acknowledgement pruning and revision reset, four map loads, ground settling, jumping/landing, actual ladder detection, terrain bounds, and terrain collision/height agreement.
- A real software OpenGL rendering run produced the test map, terrain/water, loading screen, and settings screen. This used Mesa llvmpipe in the Linux build environment, not the user's Windows GPU. The render test found and corrected reversed terrain winding and excessive lighting.
- Native HTTP requests reached the live account endpoint and all seven currently listed community games. An unauthenticated game-ticket request correctly returned 401 without a ticket. No test account was created and no user's credentials were requested.
- Installer contents are extracted and compared against their expected engine/game-pack/launcher hashes. The native pack is also opened with the matching Linux release runtime for a packaged-resource startup check.
- The release adds a separate preview channel. Stable installer/feed, worker code, bindings, accounts, and saved games are preserved.

The measured local smoke jump reached approximately 6.19 studs above its starting point and settled near ground level. This is an automated physics baseline, not a hands-on feel verdict. Map-build timing varies under concurrent packaging load; observed Crossroads builds were about 220–321 ms for 1,728 parts in this environment.

## Not yet production-ready

Windows installation and an interactive Windows playthrough have not been performed here. Two authenticated real clients, latency/loss simulations, reconnect behavior during a real game, authoritative correction behavior, and the complete update/relaunch lifecycle on Windows remain unverified. A local physics fixture or rendered screenshot is not proof of multiplayer quality.

Native gameplay feature parity is incomplete: full avatar customization (faces, accessories, packages/materials), the remaining tools/building controls and tool effects/projectiles, all game-specific interfaces/mechanics, moderation-specific world presentation, touch/gamepad controls, complete audio behavior, ratings/server lists in the native game page,  still need porting and validation. These limitations remain in 0.2.1 and are not claimed complete by the new installer. Stored data is unchanged. In particular the native build editor has not been ported, and its launch route explains this rather than silently redirecting or discarding a world.

## Try this checkpoint

1. Install **Epikblox-0.2.1-Setup.exe**. Website Play links open the native client, including published community games.
2. Open **Private gameplay test** first. Use WASD, Space, right mouse drag, and the wheel. Test seams, stairs, ramps, the ceiling/corner, ladder, and moving platform. Esc opens Settings.
3. Sign in with an existing account to try an existing game. Use T for chat and 1–3 for the implemented tools. Do not treat a successful join as completed multiplayer validation.
4. Check Settings → Check for updates. Updates are delivered through the separate native-preview channel, not the stable Electron feed.
5. Before the production switch, compare two real clients in the same game and record correction spikes, tool direction, platform carry, death/spawn, reconnects, and poor-network behavior. Complete the missing features above and validate on the target Windows machine.

## Build

Install Godot 4.7.2 and its matching Windows x86-64 release template, plus NSIS. Run:

```sh
python native-client/build.py --godot /path/to/godot \
  --windows-template /path/to/windows_release_x86_64.exe \
  --makensis /path/to/makensis
```

Run the automated native checks with:

```sh
godot --headless --path native-client --editor --import --quit
godot --headless --path native-client --script tests/smoke.gd
```

`native-client/LICENSES.txt` includes Godot/third-party, Source Sans Pro, and NSIS notices. `asset-manifest.json` records copied asset hashes. Rebuild the pack and release manifest whenever any shipped code or asset changes; never silently replace a published version's hashed components.

## Release 115 changes

- Compact translucent in-game player list, driven by server membership, with Tab visibility toggle and no tan backing.
- Shared player/game search on the website and native header; actual player headshots above game results.
- Optional Windows Discord Rich Presence, with public game details, elapsed time, Settings toggle and clean shutdown.
- Native text/image selection, disabled context menus and scrolling without visible scrollbars.
- Header authentication removed; login/account actions and logout live in Settings. Existing web login pages remain available.
- Protocol validation and local single-instance forwarding; server-specific links and community IDs resolve through the existing APIs.
- Native NSIS default download and a final Electron update bridge (1.290.11420 → native 0.2.1). Native component updates retain the existing verified chunk protocol.

See `qa/native115/` for tests. This environment did not provide a real Windows desktop/Discord session or two authenticated players; those tests are still required.
