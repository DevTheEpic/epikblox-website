# Imported classic places

User-supplied XML place files are preserved as `original.rbxl` in each downloadable source ZIP. Every Script and LocalScript Source value is extracted to its own Lua file, including disabled script templates cloned by tools. Each manifest records its original hierarchy, state and checksum. The downloadable source ZIPs contain the same source and Lua files.

- DoomSpire and Towers (2006): 1,169 workspace parts, seven Tools, three HopperBins, 22 Lua scripts.
- OH NOES! The moon is falling! (2007): 702 workspace parts, empty StarterPack, six Lua scripts. MoonScript credits BaronOBeefdip (EdduTheArdo).

The browser does not execute the Roblox Lua VM. `combat.js`, `building-tools.js`, and `place-behaviors.js` adapt these scripts to the existing authoritative Rapier multiplayer engine. Moon altitude falls 10 studs per second, regenerates after 200 + 2 seconds, and breaks parts/players on contact. DoomSpire hides at 90 seconds and restores two seconds later; the Moon place's spire has its separate 220 + 2 second cycle. Native Roblox joints and the BodyPosition spring are approximated by the existing engine. Building tools have server-validated reach, protected anchored terrain, and bounded temporary parts to keep shared rooms stable.

Meshes, icons and WAVs referenced through rbxasset:// are from the already-used Roblox 2008 client archive at https://github.com/MaximumADHD/Roblox-2008-Client. Mesh version 1.00 coordinates are converted at half scale. Original Roblox assets and place scripts remain attributed to their respective authors; no new ownership claim is made. The uploaded Moon file references a remote decal asset 2285929 that is not embedded in the XML; the map uses the original gray spherical part without that unavailable decal.

Game SVG thumbnails are newly rendered from the imported map geometry, not claimed to be archived Roblox thumbnails. The Moon thumbnail depicts the actual 60-second phase. Reproduce with `python scripts/import-classic-places.py <upload-directory>` and `python scripts/render-place-thumbnails.py`.
