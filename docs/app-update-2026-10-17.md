# App update, 17 October 2026

Source baseline: `924e8eb17d21c7687cc455a2a1c9c03c6e1ee252`.
The published Windows feed before this update identified version `1.286.9706`.
The user's installed version is unknown. No Windows or Android device was available.

## Changes

- Startup checks for updates immediately and shows progress before Home. Available updates download and install automatically; stalled/offline startup can continue. Active games are not restarted. Installer errors retain the verified download for retry, and bounded local diagnostics record the actual installed version. Old portable wrappers without this updater require one replacement installation.
- Release packaging validates feed SHA-512 and installer filename; size is checked when supplied by electron-builder. The download manifest now includes the release version.
- Browser players can browse player-made games but require the app to join them. Ticket issuance rejects browser community joins; Render verifies the signed native-client classification. Desktop/Android markers select platform behavior and are not device attestation. Account, moderation, agreement, revision, and editor permissions still apply. Official games remain playable on the website.
- Game scene/UI work is capped at 60 FPS, visible unfocused work at 15 FPS, and hidden rendering stops. Fixed-step physics remains unchanged; automatic resolution recovers using sustained frame rate so high-refresh frame pacing does not leave quality reduced after a slowdown. Moving water reflection captures are bounded at 20 FPS (15 in Build). GPU selection uses the browser/OS default while retaining hardware acceleration.
- Slow avatar rotation draws at most 30 FPS (10 for software rendering); static, hidden, and offscreen previews stay idle, and dragging remains responsive.
- Portrait SVG bitmap composition uses groups and explicit clipping instead of tiny nested viewports. Raster tests reproduce and fix missing visor textures and transparent avatars while retaining face/clothing texture detail. Portrait deadlines now allow the existing server budget; canceled/replaced cards release their requests, and failed images retain bounded visible retries. Portrait cache revision is invalidated.
- The Render health response exposes its deployed commit revision to verify rollout. Browser module generation is now `build-53`.

## Verification

- Production website and desktop engine builds passed.
- 92 focused tests passed, including real Worker request dispatch, app/browser access, updater startup/install failures/feed validation, appearance loading/disposal, actual raster pixels, render scheduling, portraits, and desktop routing/cache behavior.
- All 28 desktop tests passed after the engine build.
- An official ASAR package was created with production dependencies; all 940 engine asset sizes and SHA-256 hashes matched after extraction, and the startup/updater files were present.
- The ASAR's `1.1.0` package version is a local source placeholder, not a shipped version or the user's installed version. CI generates the actual release version from the release commit.

These are build, behavior, and raster checks, not device CPU/GPU measurements.
Windows installation/restart, Android, GPU frame times, and before/after device utilization remain untested. The whole historical test suite was not rerun; prior unrelated failures were not changed.
