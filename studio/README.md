# EpikBlox Studio milestone

Open `UserData/EpikBloxStudio.exe` in the extracted Windows bundle. Studio and the player launch the same native engine executable. Studio selects editor mode and uses the same saved sign-in. Creating a hosted place requires Build access and a backend with Studio format 2.

## Build and test the Join Beacon place

1. Open Studio, give a new place a name and choose **Create**. The new private draft starts with a baseplate and spawn.
2. Choose **Home → Join Beacon**. This inserts a real part, a server script and a local script into the current draft. Select each in Explorer to see its properties and source.
3. Choose **Save**, close the draft, then open it again from **My places**.
4. Choose **Play**. The test server takes a private snapshot. Use WASD to move and Space to jump. **Stop** brings back the editing camera and draft.
5. Choose **Publish** to create a numbered version. The normal player can join that version. The first player sees a green beacon and their own welcome message. A second player turns it blue on both screens. A player leaving turns it red.

Move, Scale and Rotate operate on the selected part. The Model ribbon lets you choose snapping. Properties exposes the position, size and rotation used by the scene. The View tab controls the panel layout and Output history. Local recovery copies are scoped to the account, place and saved revision. Restoring one brings edits back into the editor. Save and Publish are separate choices.

## Shared runtime

| System | Implementation |
| --- | --- |
| Viewport and player | Both draw the same native map through the EpikBlox C renderer, raylib and OpenGL 3.3. The project supplies the shaders, surfaces, models, sky, water and draw calls. Keeping this path preserves the existing player and asset formats. Editor selection and transform handles are drawn separately. |
| Movement, collision and networking | The native player uses the existing character controller, Rapier and server reconciliation in either play mode. The multiplayer process owns shared state and validates movement. The editing camera runs independently. |
| Place data | MongoDB stores private drafts and immutable published revisions. Preview snapshots have their own identifiers, access checks and expiration. Legacy game records are retained. The editor will reject a save or publish against a backend that cannot preserve scripts. |
| Scripts | The server compiles a bounded event language. Server programs can handle player join and departure, check the player count and change a named part’s color. Local programs can display a personalized message after the local character joins. The client receives only validated local instructions. |

### Authoring tools in 0.4.9

Home offers ordinary part insertion, editing history, Save and Publish. Model contains Move, Scale, Rotate, snapping, multi-selection and model operations. Ctrl-click selects additional objects. Explorer supports search, expansion, renaming, reparenting and a context menu. Copying a group preserves its children and assigns fresh IDs on paste. Property changes affect the actual selected objects. Supported part settings include shape, studded or smooth surfaces, color, transparency, anchoring and collision.

Lighting sets the scene clock used by the native sky and directional lighting. Spatial Sound objects can be parented, positioned, enabled, and assigned a built-in clip, volume and audible radius. Preview and the published map load those settings. The bounded script language and instructions described above still apply. A general Lua interpreter, user-imported sound libraries, point-light authoring and a third-party plugin API remain future work.

Enhanced places require a format 3 server for Save, Play and Publish. Compatible older clients can still work with their existing format 2 places. The local host from this source version supports format 3. On a loopback host with the runtime configured, the Test tab offers a second player for the same isolated preview. Stop revokes the preview.

For the visual freeze diagnostic, see the [player logging instructions](../native-rust/README.md).

## Try the candidate locally

To build and publish games on your computer in an isolated environment, use Node.js 22 or newer, a local MongoDB replica-set primary, this source checkout and the extracted Windows candidate. Install the repository dependencies with `npm ci` and `npm ci --prefix multiplayer-server`.

From the repository root, start the local service with the address of your local MongoDB primary and the extracted runtime path. This example assumes the replica set is named `rs0`.

```powershell
node studio/local-server.mjs --mongo="mongodb://127.0.0.1:27017/epikblox_studio_local?replicaSet=rs0" --runtime="C:\EpikBlox\UserData\Runtime\EpikBlox.exe"
```

The terminal opens Studio and prints sign-in codes for local identities. Use the creator identity in Studio. After publishing the beacon, enter `list` in that terminal to find the place ID, then `peer community:<placeId>` to launch a separate player. Use the peer identity there. The host stores places in its dedicated local database across restarts. Type `quit` to close the local host.

## Reproduce the checks

After installing the repository dependencies and building the native binaries and examples, run these commands from the repository root.

```sh
node --test tests/studio-publication.test.js multiplayer-server/room-scripts.test.js
node native-rust/check-studio-game.mjs native-rust/target/release/examples/studio_peer
xvfb-run -a -s '-screen 0 1400x900x24' node native-rust/check-studio-game.mjs --gui native-rust/target/release/EpikBlox /tmp/epik-studio-captures
```

The harness creates two local test identities and issues real signed game tickets. It uses the production publish, ticket, room, physics and script code. With `EPIK_TEST_MONGODB_URI` set to a disposable local replica set, publication and reload exercise MongoDB transactions. Without it the test substitutes an in-memory database. The GUI test starts actual Studio and player processes, drives their windows and checks rendered beacon colors on both screens. The session-level test restarts the multiplayer server and rejoins the pinned revision.

The local Linux run used MongoDB 7.0.45 and Mesa llvmpipe. It verified saving and reopening the draft, authoring and publishing the two scripts, private Play and Stop, collision, personalized UI, the replicated beacon, leaving and rejoining, and reloading the same publication after restarting the multiplayer process. The Windows workflow builds the x64 ZIP and uses software OpenGL for its desktop checks.
