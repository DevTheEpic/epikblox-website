export const studioGuide = [
  {
    id: 'first-place',
    title: 'Create your first place',
    summary: 'Start a small project you can save, test, and publish yourself.',
    html: `<ol>
      <li>On Windows, run the installer from the <a href="/download/">Download page</a>, then open <strong>EPIKBLOX Studio</strong>. Player is the app you will use later to join the finished game.</li>
      <li>Sign in with the account that will own the game, or choose <strong>Guest</strong> to practice locally. You can sign in when you save a draft to the website.</li>
      <li>Choose <strong>File → New</strong> (<kbd>Ctrl</kbd> + <kbd>N</kbd>). Use <strong>File → Save As</strong> and give the place a name, such as <code>First Crossing.epik</code>. Pick a folder you can find again.</li>
      <li>Open <strong>View → Explorer</strong> and <strong>View → Properties</strong>. Expand <strong>Workspace</strong> in Explorer. Selecting a part there shows its settings in Properties and its outline in the 3D view.</li>
      <li>In the 3D view, hold the right mouse button and move the mouse to look around. Use <kbd>W</kbd>, <kbd>A</kbd>, <kbd>S</kbd>, and <kbd>D</kbd> to move the editing camera. Release the mouse button to select objects again. Find the <strong>SpawnLocation</strong> on the baseplate so you can build near where you will appear.</li>
    </ol>`
  },
  {
    id: 'build-platforms',
    title: 'Build a crossing with three platforms',
    summary: 'Use size, color, position, and collision to make a short jumping course.',
    html: `<ol>
      <li>Point the editor camera at a clear patch of ground beside the spawn. Choose <strong>Insert → Part</strong>. With the new part selected, change its <strong>Name</strong> to <code>StartPlatform</code> in Properties.</li>
      <li>Turn on <strong>Anchored</strong> and <strong>CanCollide</strong>. Anchored keeps the platform in place under gravity. CanCollide gives the player a surface to stand on.</li>
      <li>Use <strong>Scale</strong> to widen the top into a platform about eight studs across and one stud thick. Select <strong>BrickColor</strong> and choose a color you can recognize from a distance.</li>
      <li>Choose <strong>Edit → Duplicate</strong> (<kbd>Ctrl</kbd> + <kbd>D</kbd>). Use a horizontal <strong>Move</strong> arrow to put the copy beside the first platform with about one stud of clear space between the edges. Name it <code>MiddlePlatform</code>. Repeat for <code>FinishPlatform</code> and give the finish a different color.</li>
      <li>Look at the crossing from the side to check the top surfaces line up, then from above to check the gaps. Use <kbd>Ctrl</kbd> + <kbd>Z</kbd> to undo a misplaced move and <kbd>Ctrl</kbd> + <kbd>Y</kbd> to redo it.</li>
    </ol>`
  },
  {
    id: 'organize-explorer',
    title: 'Organize the place in Explorer',
    summary: 'Give related parts a common parent and choose where game logic belongs.',
    html: `<p>In Explorer, hold <kbd>Ctrl</kbd> and click each of the three platforms. Choose <strong>Format → Group</strong> (<kbd>Ctrl</kbd> + <kbd>G</kbd>). Name the model <code>Crossing</code> and expand it in Workspace. The three names should still be visible as children. <strong>Format → Ungroup</strong> reverses the grouping.</p>
    <dl><dt><strong>Workspace</strong></dt><dd>Keep the crossing and other objects that should appear in the world here.</dd>
      <dt><strong>ServerScriptService</strong></dt><dd>Put server Scripts here for game-wide rules, such as starting a round.</dd>
      <dt><strong>ServerStorage</strong></dt><dd>Store templates that only the server needs here. A platform under this service will not appear on the course.</dd>
      <dt><strong>ReplicatedStorage</strong></dt><dd>Put objects that both the server and the clients need to read here. Use Workspace for the copy you want players to walk on.</dd></dl>`
  },
  {
    id: 'first-script',
    title: 'Make the finish line respond',
    summary: 'Add a server Script and see when a character touches the finish platform.',
    html: `<p>Select <code>FinishPlatform</code> in Explorer and choose <strong>Insert → Object → Script</strong>. Check that the Script is a child of the platform. Double-click the Script, replace its contents with the example, and return to the place tab.</p>
    <pre><code>local finish = script.Parent
local reached = {}

finish.Touched:connect(function(hit)
    local character = hit.Parent
    if character and character:FindFirstChild("Humanoid") and not reached[character] then
        reached[character] = true
        print(character.Name .. " reached the finish")
    end
end)</code></pre>
    <p><code>Touched</code> supplies the part that made contact. Looking for a Humanoid in its parent filters out loose bricks. The table remembers each character so its arms and legs do not count as separate finishes. A respawned character can finish again.</p>`
  },
  {
    id: 'playtest',
    title: 'Playtest and revise',
    summary: 'Walk the route, check Output, and make the next edit in the saved world.',
    html: `<ol><li>Open <strong>View → Output</strong>, then choose <strong>Tools → Test → Solo</strong> or the green Play button. Walk with <kbd>W</kbd>, <kbd>A</kbd>, <kbd>S</kbd>, <kbd>D</kbd> and use <kbd>Space</kbd> to jump.</li>
      <li>Jump from the start to the finish. When your character touches the finish, look in Output for your character name followed by <samp>reached the finish</samp>. Step off and back on to check that the same character is counted once.</li>
      <li>Press <strong>Stop</strong> to return to the editing world. If a jump felt too wide, move that platform closer now. Save with <kbd>Ctrl</kbd> + <kbd>S</kbd> and start a fresh test.</li>
      <li>Stop again. Choose <strong>File → Close</strong>, then <strong>File → Open</strong> and open your saved <code>.epik</code>. Check that the finish still has its color and Script. This tests your local save before you publish.</li></ol>`
  },
  {
    id: 'add-media',
    title: 'Use an uploaded image, sound, or mesh',
    summary: 'Use a Studio asset reference that other players can resolve.',
    html: `<ol><li>Choose an existing item in the <a href="/assets">Asset Library</a>, or sign in and <a href="/assets/upload">upload your own asset</a>. The upload form lists the supported formats and sizes.</li>
      <li>On the asset page, copy the whole <strong>Studio asset reference</strong>, including <code>epikbloxassetid://</code> and the number.</li>
      <li>For a finish sign, insert a <strong>Decal</strong> under the finish platform. Set its <strong>Texture</strong> to the image reference and choose the <strong>Face</strong> that should display it, such as Top.</li>
      <li>For sound use a sound reference in <strong>SoundId</strong>. For a file mesh use a mesh reference in <strong>MeshId</strong>. The asset type must match the property. Save the place, reopen it and check it again after joining from Player.</li></ol>`
  },
  {
    id: 'publish-place',
    title: 'Save a draft and publish to Player',
    summary: 'Keep a local copy, save to your account, and release a version others can join.',
    html: `<ol><li>Stop the playtest and save the local <code>.epik</code>. Choose <strong>File → Save to Epikblox</strong>. Sign in if prompted, enter the place name on the first save, and wait for the saved confirmation. This creates or updates your website draft.</li>
      <li>To work on that draft in a later session, use <strong>File → Open from Epikblox</strong> and select it by name. This keeps your next save associated with the same place.</li>
      <li>When the draft is ready for players, choose <strong>File → Publish to Epikblox</strong>. Check the name in the confirmation before approving. Wait for the message that your place was published.</li>
      <li>Open its game page on the website, choose Play, and join a fresh session in EPIKBLOX Player. Walk the crossing and check the finish color and any decal. To release another edit, open the same draft, change it, test it, and publish it again.</li></ol>`
  }
];

export const troubleshootingGuide = [
  {
    id: 'missing-dll',
    title: 'Studio or Player will not open',
    summary: 'Windows reports a missing DLL, or the app fails immediately after an update.',
    html: `<p>If Windows names <code>EpikbloxLuau.dll</code> or another missing file, the program cannot start with that installation. Save work in any open Epikblox windows, close them, and run <code>einstall.exe</code> from the <a href="/download/">official Download page</a>. Launch the installed Studio or Player from the Start menu. An older executable in Downloads may still point at its old folder.</p>
    <p>If a file disappears again, check Windows Security’s Protection history for its name. Report the detection name, file name, and app version if available. Keep security protection on and get the complete installer from the official page.</p>`
  },
  {
    id: 'website-play',
    title: 'I click Play on the website and no game opens',
    summary: 'Check whether the browser handed the game link to the installed Player.',
    html: `<ol><li>Open <strong>EPIKBLOX Player</strong> from your installation folder or Start menu. If Windows reports a missing file, follow the <a href="#missing-dll">installation steps</a> first.</li>
      <li>In Player, sign in and open the same game from Games. If you can join there, return to its website page and click <strong>Play</strong> once. When the browser asks to open Epikblox, choose Open. If Windows asks for an app for an <code>epikblox://</code> link, check that the current Player is installed.</li>
      <li>If the app opens but the game fails to join, try another game from the same Player. Report the affected game, whether the second game worked, and the exact join message. That distinguishes a launch problem from a problem loading one game.</li></ol>`
  },
  {
    id: 'play-disabled',
    title: 'The green Play button is unavailable',
    summary: 'Check the open place, test state, and service connection.',
    html: `<ol><li>Open a place using <strong>File → New</strong> or <strong>File → Open</strong> and select its place tab. If a test is already running, press <strong>Stop</strong> first.</li>
      <li>Check that you can reach the website. Studio also checks the game server and the app’s update ID before enabling Play. An offline connection, unavailable service, or incompatible build can leave the button disabled.</li>
      <li>Save the place locally. Install any pending Epikblox update, reopen the place, and allow the connection check to run again. If it stays disabled, report the Studio version and whether the website and Player can open the same game.</li></ol>`
  },
  {
    id: 'physics-placement',
    title: 'My platform falls, disappears, or lets players through',
    summary: 'Check the parent, Anchored, and CanCollide in editing mode.',
    html: `<ol><li>Stop the test, expand the part’s parents in Explorer, and make sure the part or its model is under <strong>Workspace</strong>. A part stored in ServerStorage is a template.</li>
      <li>For a fixed platform, enable <strong>Anchored</strong> so gravity cannot move it, and <strong>CanCollide</strong> so it supports characters. Check <strong>Transparency</strong> if the surface is solid but invisible.</li>
      <li>Move the spawn clear of the platform and check the height from the side. Start a fresh Solo test and approach from the ground. If a property changes only during the test, inspect Scripts that write to that part.</li></ol>`
  },
  {
    id: 'script-output',
    title: 'A Script is silent or reports an error',
    summary: 'Find out whether it started, which side ran it, and which line failed.',
    html: `<ol><li>Stop the test. Open <strong>View → Output</strong>. In the editing copy of a server Script, put <code>print("Finish script started")</code> on its first line. Start a new test and look for the message marked <samp>[Server]</samp>.</li>
      <li>If the first line prints, move a second print just inside the event you are testing. If only the first prints, inspect the event connection, the object it listens to, and the action that should trigger it.</li>
      <li>If no line prints, check the first error in Output, including its path and line number. Check that you inserted a <strong>Script</strong> for a server rule, that it is enabled, and that it is in an executing location such as ServerScriptService or a part in Workspace. A LocalScript runs in a client context.</li>
      <li>For a missing child, expand the exact parent in Explorer and compare the child’s spelling and capitalization. Change the script in editing mode, return to the place, and start a new test to see the change.</li></ol>`
  },
  {
    id: 'script-budget',
    title: 'A script exceeds its execution budget',
    summary: 'Reduce the amount of work performed before a script gives other work a turn.',
    html: `<p>Read the script name and line in Output. Start with loops that never exit, scans of the whole place on every touch, or event handlers that connect another handler each time they run.</p>
    <ul><li>For work that should happen once on contact, connect <code>Touched</code> once and remember which character has triggered it.</li>
      <li>For a repeating timer, call <code>wait(1)</code> between updates. For a long list of objects, process a small batch, call <code>wait()</code>, then continue with the next batch.</li>
      <li>Test with a handful of objects first. Increase the count, check that the last object still gets processed, and move your character during the test to see whether the game stays responsive.</li></ul>`
  },
  {
    id: 'missing-media',
    title: 'A decal is blank, a mesh is missing, or a sound is silent',
    summary: 'Check the uploaded asset, the property that uses it, and what triggers it.',
    html: `<ol><li>Open the item in the <a href="/assets">Asset Library</a>. Check the type and creator. Preview the image or audio if available. For a mesh, check the listed type and triangle count.</li>
      <li>Copy the full <strong>Studio asset reference</strong> into <strong>Texture</strong> for a decal, <strong>MeshId</strong> for a file mesh, or <strong>SoundId</strong> for a sound. A file path on your computer cannot supply media to another player.</li>
      <li>For a decal, check its parent and Face. For a sound, check the volume and reproduce the event that actually calls <code>Play()</code>. For a mesh, check its scale and the parent part.</li>
      <li>If upload itself fails, check the form’s format limits. An image must be a PNG up to 512 KiB and 2048 × 2048 pixels. Audio must be PCM WAV up to 5 MiB and two minutes. Mesh uploads accept classic version 1.00 <code>.mesh</code> files up to 1 MiB and 4,096 triangles. Export the supported format and upload again.</li></ol>`
  },
  {
    id: 'publish-fails',
    title: 'Publishing fails or the latest edit is missing',
    summary: 'Use the website error to distinguish a draft, a conflict, and a content limit.',
    html: `<dl><dt><strong>The game still shows the old course.</strong></dt><dd>Stop the test and reopen the intended draft with <strong>File → Open from Epikblox</strong>. Check your edit. Use <strong>Publish to Epikblox</strong>, wait for the published confirmation, and join the game page in a fresh session. <strong>Save to Epikblox</strong> alone updates the draft.</dd>
      <dt><strong>The website revision has changed.</strong></dt><dd>Save your local work under a separate <code>.epik</code> name. Reopen the latest cloud draft, compare the two, and reapply the intended edits to the latest version before publishing.</dd>
      <dt><strong>The game exceeds 100,000 parts.</strong></dt><dd>Parts inside models and folders count too. Work in a backup copy and consolidate repeated geometry. Grouping existing parts into one model keeps the same part count.</dd>
      <dt><strong>An unsupported class, property, or media reference is named.</strong></dt><dd>Use the object and parent named in the error to locate it in Explorer. For a media property, use the matching Asset Library reference. For an imported object, keep a local backup and replace it with a supported object only if it can provide the behavior you need. If the named object is an internal service you cannot see, report the full error and build version.</dd></dl>`
  },
  {
    id: 'terrain-or-crash',
    title: 'A terrain warning closes the app, or a place keeps crashing',
    summary: 'Isolate whether the failure follows the installation or one particular place.',
    html: `<p>If the message says <samp>This game contains terrain</samp>, the classic Windows runtime cannot open that terrain place in this release and closes after the message. Keep the original. Use a terrain-free copy from the creator, or build the playable ground from Parts in a separate place.</p>
    <p>For a different crash, create a small local place with one anchored part and run a Solo test. If that works, reopen a backup of the affected place and identify the smallest change that reproduces the failure. A useful report includes the app and version from <strong>Help → About Epikblox</strong> in Studio, the game or file name, the exact error, and the steps from opening the place. Remove passwords and account tokens from any screenshot or log you share.</p>`
  }
];
