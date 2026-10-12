# EpikBlox loading changes — verification report

Status: **candidate changes; not a completed device-performance fix and not ready for automatic production rollout**.

## Source and affected application

- GitHub `main` was checked directly and points to audited commit `5383d86ef49c5a41dcb7c5264555d2aab44f710c`. There were **no commits after the audit** to re-review at the start of this work.
- The user selected **installed Windows app**, not the old portable wrapper or Android Online.
- **Actual installed Windows version: unknown.** No device was connected. The repository/package placeholder `1.1.0` is not evidence of the installed version; release packaging replaces it. The Windows app bundles pages. Android Online uses live website pages.
- Work was restored into an isolated checkout using GitHub file/blob hashes, rather than editing the stale workspace checkout. Legacy archived files and large, unused release/media binaries were not fully restored; this is not a full release reproducibility claim.

## Measurements and limitations

No production/device before-and-after performance numbers are claimed.

| Page | Production website cold/warm | Installed Windows cold/warm | Android device |
| --- | --- | --- | --- |
| Home | Not profiled | Not available | Not available |
| Character | Not profiled | Not available | Not available |
| Catalog | Not profiled | Not available | Not available |
| Members | Not profiled | Not available | Not available |
| Friends | Not profiled | Not available | Not available |
| Games | Not profiled | Not available | Not available |

The available cloud browser opened the production Home page, but its read-only evaluation scope did not expose `performance`. The local environment is Linux, has no usable installed Chromium/Electron runtime, and the official profiling-browser download failed. No Windows or Android device was attached. Shell/controls/account/avatar times, request waterfalls, real long tasks, idle CPU, frame times, GPU uploads/compilation, image decode cost, navigation memory, updater bandwidth contention and trailer cost therefore remain **unmeasured**, before and after. DOM/unit-test runtimes below are not device measurements.

`node scripts/copy-assets.mjs` and `node desktop/build-engine.mjs` produced the website and bundled desktop engine. The build used the locally available Cipher recording, verified against the build script's exact SHA-256, rather than substituting media. An actual ASAR archive was packed and its **929 manifest assets** checked against their recorded sizes and SHA-256 hashes. This is archive-integrity validation, **not running the installed Windows app or an ASAR protocol performance test**.

## Changes and reasons

Paths below are repository-relative.

| Files | Change and purpose |
| --- | --- |
| `epikblox-blank/public/pages/character.js` | Reveal authorized basic controls without awaiting optional faces; five-second optional request deadline and explicit retry state; preserve the saved face and any newer selection; request catalog and creations concurrently; bounded/debounced wardrobe grids. |
| `public/asset-loading.js` (under `epikblox-blank`) | Shared in-flight bytes, four active requests, bounded queue and wait, one transient retry, no retry for missing assets, failure eviction; latest-selection scheduler keeps only current work and newest pending selection. |
| `public/avatar-preview.js`, `public/avatar-readiness.js` | Stage a complete appearance offscreen; keep prior complete preview/neutral placeholder; explicit readiness results; initialize final textures and compile with final target lighting using vendored Three r180 APIs; coalesce obsolete appearances; render locked/static previews on demand; pause hidden/offscreen work; dispose owned model resources and stale stages. |
| `public/avatar-surfaces.js` | Explicit face/clothing preparation results, failure recovery without permanently cached null faces, and separate preparation/application for an atomic commit. Shared textures remain owned by caches, not individual previews. |
| `public/accessories.js`, `public/creations.js` | Separate uploaded accessory preparation from attachment, reuse asset work, bound metadata fetches and report incomplete outfits. |
| `public/bustus-override.js`, `public/classic-water.js` | Fetch independent material maps concurrently through the bounded loader; preserve opaque water fallback; bound the atlas wait; dispose successful sibling texture loads if another map fails. |
| `public/game.js`, `public/outfit-sync.js` | Complete resource readiness includes clothing and face; stage final shaders on a detached rig before changing the live rig; latest-generation guards; explicit per-avatar fallback deadline; local readiness is separate from remote cosmetics. Physics, movement and the live animation mixer remain in place. |
| `public/card-window.js`, `public/pages/catalog.js` | 24 cards per grid page, reused unchanged DOM nodes, observer cleanup and 150ms debounced filtering. Search still covers the full dataset and existing lazy portrait loading remains. |
| `public/avatars.js` | Keep successful static portraits as images; visible-only bounded retries and lightweight failure images instead of mass queued 3D snapshots; shared four-slot lazy list queue; recreate disposed previews/observers on BFCache return. |
| `public/pages/friends.js`, `public/pages/members.js` | Append/reuse friend rows; lazy portraits with fixed dimensions; clean old portrait observers when replacing a member search. |
| `public/pages/games.js`, `public/game-activity.js` | One initial ratings request and live connection; discover added count nodes without reconnecting; update text counts and avoid reordering/pagination replacement when visible ordering is unchanged; preserve focus when moving existing cards. |
| `src/avatar-image.js`, `multiplayer-server/avatar-images.js`, `multiplayer-server/avatar-image-worker.js` | Server's 16-second budget includes queue wait, within the edge's 20-second deadline; eight pending jobs, unchanged two active jobs, coalescing, consumer cancellation, 503 overload, hard restart of a stalled worker, authoritative appearance metadata hash cache/ETag. Profile/moderation eligibility is checked before serving a cached render. |
| `desktop/routing.cjs` | Trusted manifest metadata and version/hash ETags; warm conditional responses avoid repeated stat/read work; mutable HTML/JSON remain no-store and legal pages remain live; preserve cookies, path validation, HEAD, ranges, If-Range, 416 and missing-file handling. |
| `desktop/build-engine.mjs` | Exclude the manifest itself from inventory; a previous manifest cannot become a stale self-entry. |
| `desktop/profiling.cjs`, `desktop/main.cjs`, `desktop/package.json` | Opt-in local protocol/read counters, process CPU/memory samples, actual runtime version and updater phase. No account data/URLs/remote telemetry. No sandbox, isolation, hardware-acceleration or updater security changes. |
| `public/assets/branding/community-banner.png`, `public/site-halloween.css`, `src/site-presentation.js` | Copy the supplied banner unchanged and center the existing logo over it; retain Halloween styling and EpikFont; version the stylesheet. Visual device validation is still outstanding. |
| `scripts/copy-assets.mjs` | Advance the existing production module cache generation. |
| `scripts/profile-pages.mjs` | Reproducible cold/warm navigation diagnostic runner for production-built pages or a real packaged executable. It is provided but has not been run successfully here. |
| `tests/performance-loading.test.js`, `tests/portrait-overload.test.js`, `desktop/tests/routing.test.cjs` | Regression coverage for failure/race/lifecycle, bounded DOM/requests, overload and versioned asset validators. |

All `public/...` entries above are under `epikblox-blank/public/`.

## Verification results

- **84 targeted tests passed, zero failed**, covering loading regressions, avatar artwork/geometry, material colors, water, corpse physics, terrain, activity, policy security and desktop routing/network/updater controls.
- Additional focused verification after the final material-resource cleanup and BFCache handler is recorded separately during implementation.
- Clean audit baseline: **439 tests; 424 passed, 15 failed**.
- Broad candidate run before correcting manifest self-inventory: **469 tests; 453 passed, 16 failed**. The extra manifest failure was corrected; all desktop tests passed in the subsequent targeted run. The other 15 failures are the same named failures reproduced on the audit baseline. The full suite is **not reported as green**.
- Baseline failures include DEV/Dev capitalization; older community-policy fixtures returning 403; Build invitation fixture behavior; welcome-handler fixtures; a portrait polygon-count assertion; moderation/ticket fixtures; and the Render/Build integration timeout. Their security-sensitive code was not weakened to make tests pass.
- Regression observations (controlled fixtures, not performance benchmarks): 100 rapid selections prepare only the first and latest and commit only the latest; a 10,000-item catalog mounts 24 cards; unchanged cards retain their nodes; 100 rapid search calls debounce to one callback; successful Games startup uses one ratings request/connection; locked previews leave no idle RAF scheduled; disposal plus 20 recreation cycles leave no scheduled RAFs; ten conditional packaged-resource requests require one initial stat/read; changed engine version invalidates ETags; overload and stale/abandoned jobs terminate within their test budgets.
- Binary banner preserved without image generation or alteration. No production asset visual-comparison claim is made.

## Remaining gates and bottlenecks to measure

1. Obtain the actual installed version from the Windows app's update status. Capture a screenshot/version string; do not infer it from the repository or feed.
2. Run the audit and candidate on the same real device/network with repeated cold/warm visits. Record sign-in/policy state so redirect/remediation pages are not mistaken for successful Character/Friends loads.
3. Measure complete visible avatar reveal and compare screenshots/video at equal quality, including water, clothing alpha, custom faces, imported accessories, rapid changes, scrolling, dragging/locking, resize, offscreen/hidden tabs and Back/Forward.
4. Exercise the actual Windows ASAR protocol, upgrade installation, conditional/range requests and cookie preservation. The archive check alone does not establish these behaviors.
5. Measure queue time under realistic portrait load. Revalidating authoritative appearance metadata trades extra metadata requests for immediate appearance/moderation correctness; DB/network cost remains a particular gate before rollout. The queue/concurrency choices need production validation.
6. Compare no-update startup with a full update download. Updater scheduling and differential-download settings were deliberately left unchanged because contention was not measured.
7. Measure the existing YouTube trailer independently. It remains unchanged and retains the requested video; there is no evidence yet to justify replacing it with click-to-play.
8. Test real Android Online and low-end Windows devices. Software fallback was covered by logic/geometry tests, not a visual device run. CPU-heavy detached staging, shader warm-up, texture-cache memory, and long-lived games need profiling.

## Running diagnostics

On a test machine with Playwright installed, point `EPIK_PROFILE_URL` at the production-built audit or candidate website and run:

```sh
node scripts/profile-pages.mjs
```

For the installed app, set `EPIK_APP_EXE` to its actual executable path. Close the app first so its single-instance lock does not hand the launch to another process. The runner records the runtime's actual version and packaged flag. Use a dedicated test account/profile, and arrange the same accepted-policy/account state for both builds; do not disable enforcement. Optional `EPIK_PROFILE_STORAGE` supplies a local Playwright state file for website runs; never commit that file.

The runner produces three cold and three warm runs for Home, Character, Catalog, Members, Friends and Games. `runs.json` contains navigation/paint records, resource timing, long tasks, RAF intervals, heap samples, and CDP idle metric deltas. `shellDOM` and `controlsDOM` are DOM-observation proxies, **not proof of painted/usable controls**. Validate those against interaction traces. Null/missing avatar readiness is not zero milliseconds. The runner does not separate actual GPU execution, texture upload, decoding and DOM CPU by itself: capture a DevTools Performance trace on the same runs for that attribution and verify final controls with real interaction. Do not label its observer/RAF samples as application render FPS.

The packaged app also supports `EPIKBLOX_PROFILE=1`; local `performance.json` in the app's user-data directory contains bounded process samples, protocol/stat/read counters and updater phases. Diagnostics are disabled by default and do not upload data. Stop profiling before normal use. Do not commit private account state or raw user session traces.

References: vendored Three.js r180 `WebGLRenderer` implementation; https://threejs.org/docs/pages/WebGLRenderer.html ; https://www.electronjs.org/docs/latest/tutorial/performance .
