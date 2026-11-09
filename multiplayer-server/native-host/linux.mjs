import {execFile, spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir, mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const run = promisify(execFile);
const runtime = fileURLToPath(new URL('../.native-openrbx/', import.meta.url));

function displayNumber(child) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Native display did not start.')),15000);
    let line='';
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',()=>{clearTimeout(timer);reject(Error('Native display exited.'));});
    child.stdio[3].on('data',chunk=>{
      line+=chunk;
      if(/^\d+\n$/.test(line)){clearTimeout(timer);resolve(':'+line.trim());}
    });
  });
}

export async function createLinuxRoomHost() {
  const root = await mkdtemp(path.join(tmpdir(), 'epikblox-native-'));
  const prefix = path.join(root, 'prefix');
  const rooms = path.join(root, 'rooms');
  const wine = path.join(runtime, 'wine/bin/wine');
  const server = path.join(runtime, 'wine/bin/wineserver');
  const env = {
    PATH: '/usr/bin:/bin',
    HOME: root,
    TMPDIR: root,
    XDG_RUNTIME_DIR: root,
    XAUTHORITY: path.join(root, 'Xauthority'),
    WINEPREFIX: prefix,
    WINEDEBUG: '-all,err+module,err+seh,err+x11drv',
    WINEDLLOVERRIDES: 'mscoree,mshtml,winemenubuilder.exe=d'
  };
  const options = {env, cwd: root, timeout: 90000, maxBuffer: 512 * 1024};
  let display;
  const close = async () => {
    try { await run(server, ['-k'], options); }
    finally { display?.kill(); await rm(root, {recursive: true, force: true}); }
  };
  try {
    await mkdir(rooms, {mode: 0o700});
    await mkdir('/tmp/.X11-unix',{mode:0o1777}).catch(error=>{if(error.code!=='EEXIST')throw error;});
    const record=Buffer.concat([Buffer.from('ffff000000000012','hex'),Buffer.from('MIT-MAGIC-COOKIE-1'),Buffer.from([0,16]),randomBytes(16)]);
    await writeFile(env.XAUTHORITY,record,{mode:0o600});
    display=spawn(path.join(runtime,'Xvfb'),['-displayfd','3','-screen','0','640x480x24','-nolisten','tcp','-auth',env.XAUTHORITY],
      {env,cwd:root,stdio:['ignore','ignore','inherit','pipe']});
    env.DISPLAY=await displayNumber(display);
    await run(wine, ['wineboot.exe', '--init'], options);
    await symlink(path.join(runtime, 'app'), path.join(prefix, 'drive_c', 'Epikblox'));
    await symlink(rooms, path.join(prefix, 'dosdevices', 'r:'));
    await rm(path.join(prefix, 'dosdevices', 'z:'), {force: true});
    await run(server, ['-p'], options);
    return {
      rooms,
      close,
      start(file) {
        const relative = path.relative(rooms, file);
        if (!/^epikblox-room-[A-Za-z0-9]+\/game\.epik$/.test(relative)) throw Error('Invalid native room path.');
        return spawn(wine, ['C:\\Epikblox\\Room.exe', '--native-room', 'R:\\' + relative.replaceAll('/', '\\')], {
          cwd: root, env, stdio: ['pipe', 'pipe', 'pipe']
        });
      }
    };
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}
