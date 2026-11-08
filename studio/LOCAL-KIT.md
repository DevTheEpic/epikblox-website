# EpikBlox Local Studio

Use this optional host to edit format 3 places, test them with two players, and publish a version to your own computer. Local identities and games are separate from the EpikBlox website. The game windows use your extracted EpikBlox 0.4.9 desktop build.

## Requirements

- Extract the **0.4.9 desktop package** and this host kit in separate folders. On Windows the runtime for this host is `UserData\Runtime\EpikBlox.exe`.
- Install **Node.js 22 LTS** (22.13 or later) or Node.js 24, including npm.
- The default local host uses the SQLite database built into Node and needs no database server installation. The ordinary hosted EpikBlox backend uses MongoDB.

## Start on Windows

Double-click **Start-Local-Studio.cmd**. Keep the terminal open. The launcher finds an adjacent extracted EpikBlox desktop app or asks for its folder. You can paste a path copied from File Explorer, including its quotation marks. On first use it installs the locked npm packages, which requires internet access. Then it starts Studio and the local host.

To give a specific path, run this in PowerShell in the folder containing the launcher.

```powershell
.\Start-Local-Studio.cmd --runtime="C:\EpikBlox\UserData\Runtime\EpikBlox.exe"
```

On Linux run `node ./Setup-Local-Studio.mjs --runtime="/path/to/EpikBlox/runtime/EpikBlox"` from the extracted kit. For manual package setup, use these same install commands from the kit directory and then call `node ./Start-Local-Studio.mjs --runtime="..."` directly.

```powershell
npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund
npm.cmd ci --prefix multiplayer-server --omit=dev --ignore-scripts --no-audit --no-fund
```

## Try two players

1. Sign in to the local Studio window as **StudioCreator**, using the temporary code printed in the terminal. The second local identity is **StudioGuest**.
2. Create a place. Choose **Home → Join Beacon** and **Save**. Select the beacon or scripts in Explorer to inspect them.
3. Open **Test → 2 Players**. Studio creates an isolated snapshot and opens a separate guest player window. When both characters join the beacon turns blue. Move and orbit the camera in either window.
4. Choose **Stop** in Studio. The guest window closes and the editor returns to the draft.
5. **Publish** creates a local version. Type `list` in the running host terminal to find the place ID. Type `peer community:1` (substitute your place ID) to open a separate player for that publication. Sign in with the **StudioGuest** code if requested. If first sign-in opens Home, click **Games**, filter by the name of your published place, open its card and choose **Play**.
6. Type `quit` in that same terminal to stop the host and its private database. Local game data stays in `LocalData\places.sqlite` for the next session. Put this kit in a writable folder and keep its `LocalData` directory if you want to retain your places.

## If the picture freezes

With the kit launcher running, copy **only the affected `.log` and `.previous.log` files** from `LocalData\diagnostics`. Their filenames identify the creator or guest. Copies are refreshed roughly twice a second and retained across Stop and quit. If possible, copy them before pressing Stop or exiting. Include which window froze, the local time, your last action, and whether audio or movement continued. The ordinary desktop package stores logs under `UserData\Profile\Diagnostics`.

Share diagnostic logs only. Keep account codes, profile folders and database files private.

## Replay the captured outfit offline

Extract **EpikBlox-Avatar-Test-Inputs.zip** and double-click **Diagnose-Avatar.cmd** in the host kit. Paste the folder that contains `manifest.json`. The launcher checks all six files and checks that the desktop runtime contains the matching visor. Sign in as **StudioCreator** using the local code printed in the terminal.

- In Studio, select your local Join Beacon place and press **Play**, or **Test → 2 Players** to add the default StudioGuest. StudioCreator wears the captured Flames shirt, Black Sweatpants, Kaynem12 Plush and 2026 visor. The guest sees the creator's outfit too.
- To test a standalone player with the same outfit, publish that place locally, type `list` in the terminal, then `peer community:1` (replace 1 with your local place ID). In this window also sign in as **StudioCreator**. If Home opens, click **Games**, filter by your published place name, open its card and choose **Play**. Use both windows for a few minutes, try moving and resizing, then copy the affected `.log` and `.previous.log` files from `LocalData\diagnostics` **before** quitting.
- To return to a default outfit, type `quit` and open **Start-Local-Studio.cmd**. Replay is memory-only. It uses your local identities, draft, permissions and published versions. No live EpikBlox sign-in is required.

To compare items, run `.\Diagnose-Avatar.cmd --outfit=plush` from PowerShell. Available choices are `full` (default), `body` (saved colors, no clothing or accessories), `shirt`, `pants`, `visor` and `plush`. Start a fresh session for each comparison.

For an explicit file path use `node ./Setup-Local-Studio.mjs --avatar-fixture="/path/to/extracted/inputs" --runtime="/path/to/native/EpikBlox"`. The native renderer reads its built-in visor from the app; the other three assets are fetched from the kit on loopback.

## Optional local MongoDB mode

To use a real local replica set instead, first install a supported MongoDB Community Server. With MongoDB 7 on x86-64, the server requires AVX. For a Celeron N5095 use the default SQLite path. [MongoDB hardware requirements](https://www.mongodb.com/docs/v7.0/administration/production-notes/)

```powershell
.\Start-Local-Studio.cmd --storage=mongo --runtime="C:\EpikBlox\UserData\Runtime\EpikBlox.exe" --mongod="C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe"
```

That option starts a dedicated database in `LocalMongoData\mongo` and keeps diagnostic copies in `LocalMongoData\diagnostics`. The launcher checks process identity before initializing or stopping its server.

## Existing local replica set

For a deliberately configured writable local replica-set primary, the original host command is also available.

```powershell
node studio\local-server.mjs --mongo="mongodb://127.0.0.1:27017/epikblox_studio_local?replicaSet=rs0" --runtime="C:\EpikBlox\UserData\Runtime\EpikBlox.exe"
```

This direct command uses temporary session profiles without the launcher's diagnostic-copy feature. The host accepts a literal loopback MongoDB address and its dedicated database name. The kit launcher instead starts an isolated replica named `epikStudioLocal` on port 43112, with local account and gameplay services on 43110 and 43111. It refuses occupied ports and unrelated data directories. To use other ports for a fresh kit database, pass e.g. `--port=43210 --mongo-port=43212 --data-dir="C:\EpikBloxTestData"`. Reuse those same settings for that database on later runs.
