import {execFileSync} from 'node:child_process';

// Render builds from multiplayer-server/. The shared account handlers resolve
// their production packages from the repository root. Local/CI installs keep
// their existing root dev dependencies intact.
if(process.env.RENDER==='true'){
 execFileSync(process.platform==='win32'?'npm.cmd':'npm',[
  '--prefix','..','ci','--omit=dev','--ignore-scripts'
 ],{stdio:'inherit'});
}
