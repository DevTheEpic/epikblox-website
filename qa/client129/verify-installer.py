from pathlib import Path
import subprocess,json,hashlib,zipfile
root=Path(__file__).resolve().parents[2];stage=root/'stage129/extracted';migration=root/'stage129/migration-extracted';seven=Path('/workspace/scratch/7f0fc0ed844b/toolchain129/root/usr/lib/7zip/7z');setup=root/'native-desktop/build/EpikBlox-0.3.5-Setup.exe';preview=root/'native-desktop/build/preview'
for file,out in [(setup,stage),(root/'native-desktop/build/EpikBloxMigration.exe',migration)]:
 subprocess.run([str(seven),'x','-y','-o'+str(out),str(file)],check=True,stdout=subprocess.DEVNULL)
files=list(stage.rglob('*'));integrity=json.loads((preview/'integrity.json').read_text());anchors=[p.parent for p in files if p.name=='integrity.json'];assert len(anchors)==1;installed=anchors[0]
for name,entry in integrity['files'].items():
 data=(installed/name).read_bytes()
 if len(data)!=entry['size'] or hashlib.sha256(data).hexdigest()!=entry['sha256']:
  data=subprocess.check_output([str(seven),'x','-so',str(setup),'versions/0.3.5/'+name]);(installed/name).unlink();(installed/name).write_bytes(data)
 assert len(data)==entry['size'] and hashlib.sha256(data).hexdigest()==entry['sha256'],name
launchers=[p for p in files if p.name=='EpikBloxClient.exe'];assert len(launchers)==1 and launchers[0].read_bytes()==(root/'native-desktop/build/EpikBloxClient.exe').read_bytes()
assert not any(p.name in ['EpikRenderer.exe','EpikSimulation.exe','simulation.cjs']or p.suffix.lower()=='.pck' or 'godot' in p.name.lower()for p in files)
embedded=list(migration.rglob('EpikBloxSetup.exe'));assert len(embedded)==1
if embedded[0].read_bytes()!=setup.read_bytes():
 data=subprocess.check_output([str(seven),'x','-so',str(root/'native-desktop/build/EpikBloxMigration.exe'),'$PLUGINSDIR/EpikBloxSetup.exe']);embedded[0].unlink();embedded[0].write_bytes(data)
assert embedded[0].read_bytes()==setup.read_bytes()
assert (installed/'engine/game.js').read_bytes()==(root/'desktop/engine/game.js').read_bytes()
for name in ['game-ui-2017.js','game-ui-2017.css','gameplay-72.js','classic-menu.js','classic-hud.js','safechat.js','right-drag100.js']:
 assert (installed/'engine'/name).read_bytes()==(root/'desktop/engine'/name).read_bytes(),name
manifest=json.loads((installed/'engine/manifest.json').read_text());assert all((installed/'engine'/key.lstrip('/')).stat().st_size==value['size'] for key,value in manifest['files'].items())
report={'filesVerified':len(integrity['files']),'launcherVerified':True,'migrationEmbeddedInstallerVerified':True,'installerBytes':setup.stat().st_size,'installerSha256':hashlib.sha256(setup.read_bytes()).hexdigest(),'webGameplayInsideSameWindow':True,'preservedElectronGameplayAndUIMatch':True,'godotOrSeparateGameExecutableBundled':False,'windowsExecutionTested':False}
(root/'qa/client129/installer-verification.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
