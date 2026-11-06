import {getGameCursorCapture} from './game-cursor.js';
import {CAPTURE_WIDTH,CAPTURE_HEIGHT,CAPTURE_FPS,CAPTURE_BITRATE} from './capture-profile.js';
// Capture this game's own rendered canvas and audio graph. No display picker,
// microphone, browser chrome or other tabs are involved.
export function createClassicCapture({doc=document,canvas,audioNode,settings,notify=()=>{},confirmSave=(_blob,_name,save)=>save(),Recorder=doc.defaultView.MediaRecorder,createHUD=()=>import('/capture-hud.js?v=3').then(module=>module.createCaptureHUD({doc,gameCanvas:canvas}))}={}){
 const win=doc.defaultView,urls=new Set(),frames=new Set();let disposed=false,starting=false,session=null,screenshotBusy=false,hud=null,hudReady=null;
 const badge=doc.createElement('button');badge.id='classic-recording';badge.type='button';badge.hidden=true;badge.title='Stop Recording (F12)';badge.setAttribute('aria-label','Stop Recording');
 const art=doc.createElement('img');art.src='/assets/ui-2013/RecordStop.png';art.alt='Stop Recording';art.width=89;art.height=41;art.draggable=false;badge.append(art);doc.body.append(badge);
 const filename=ext=>'EpikBlox-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+ext;
 function showRecording(value){badge.hidden=!value;doc.body.classList.toggle('classic-recording-active',value);}
 function save(blob,name){
  if(disposed||!blob?.size)return;const url=win.URL.createObjectURL(blob);urls.add(url);const a=doc.createElement('a');a.href=url;a.download=name;doc.body.append(a);a.click();a.remove();
  win.setTimeout(()=>{win.URL.revokeObjectURL(url);urls.delete(url);},60000);
 }
 async function overlay(){
  let timeout;
  try{
   if(!hudReady)hudReady=Promise.resolve().then(createHUD).then(value=>{if(disposed){value.dispose();return null;}hud=value;return value;}).catch(error=>{hudReady=null;throw error;});
   const result=await Promise.race([hudReady.then(current=>current?.snapshot({force:true})),new Promise((_,reject)=>{timeout=win.setTimeout(()=>reject(Error('Interface capture timed out.')),8000);})]);return result;
  }catch(error){throw Error('The game interface could not be captured. Please try again. '+(error.message||''));}
  finally{win.clearTimeout(timeout);}
 }
 function nextFrame(draw){
  if(disposed)return Promise.reject(Error('Capture closed.'));
  return new Promise((resolve,reject)=>{const task={draw,resolve,reject,timer:win.setTimeout(()=>{frames.delete(task);reject(Error('The game is not drawing. Resume the game and try again.'));},10000)};frames.add(task);});
 }
 function output(){
  if(!canvas?.width||!canvas?.height)throw Error('The game has not drawn a frame yet.');
  const out=doc.createElement('canvas'),scale=Math.min(1,CAPTURE_WIDTH/canvas.width,CAPTURE_HEIGHT/canvas.height);
  out.width=Math.max(2,Math.floor(canvas.width*scale/2)*2);out.height=Math.max(2,Math.floor(canvas.height*scale/2)*2);
  const context=out.getContext('2d',{alpha:false});if(!context)throw Error('Your browser could not create the capture image.');return{canvas:out,context};
 }
 function draw(target,overlayImage=null){
  const {context:ctx,canvas:out}=target,scale=Math.min(out.width/canvas.width,out.height/canvas.height),width=canvas.width*scale,height=canvas.height*scale;
  ctx.filter='none';ctx.fillStyle='#000';ctx.fillRect(0,0,out.width,out.height);
  ctx.filter=canvas.style.filter||'none';ctx.drawImage(canvas,(out.width-width)/2,(out.height-height)/2,width,height);ctx.filter='none';
  if(overlayImage)ctx.drawImage(overlayImage,(out.width-width)/2,(out.height-height)/2,width,height);
  const cursor=getGameCursorCapture(doc);if(cursor?.image.complete&&cursor.image.naturalWidth){const sx=width/win.innerWidth,sy=height/win.innerHeight;ctx.drawImage(cursor.image,(out.width-width)/2+cursor.left*sx,(out.height-height)/2+cursor.top*sy,cursor.width*sx,cursor.height*sy);}
 }
 async function screenshot(){
  if(disposed||screenshotBusy)return;screenshotBusy=true;
  try{
   // Copy synchronously at the end of the real render frame, before WebGL clears
   // its drawing buffer. Encode the retained 2D copy asynchronously afterwards.
   const image=await overlay();
   const target=await nextFrame(()=>{const out=output();draw(out,image);return out.canvas;});
   const blob=await new Promise((resolve,reject)=>target.toBlob(value=>value?resolve(value):reject(Error('The screenshot could not be encoded.')),'image/png'));
   if(!disposed){save(blob,filename('png'));notify('Screenshot','PNG download started.');}
  }finally{screenshotBusy=false;}
 }
 function cleanup(active){
  win.clearTimeout(active.limitTimer);win.clearTimeout(active.stopTimer);
  if(active.mix)try{audioNode.disconnect(active.mix);}catch{}
  for(const track of active.stream?.getTracks()||[])track.stop();active.mix=null;
 }
 function finish(active){
  if(active.finished)return;active.finished=true;cleanup(active);if(session===active)session=null;showRecording(false);
  const type=active.recorder?.mimeType||active.chunks[0]?.type||'video/webm',blob=new Blob(active.chunks,{type});active.chunks=[];
  active.resolveFinished();if(disposed)return;
  if(!blob.size){notify('Recording','No video frames were saved. Please start another recording.');return;}
  const name=filename(type.includes('mp4')?'mp4':'webm');
  if(settings?.value.captureMode==='save')save(blob,name);else confirmSave(blob,name,()=>save(blob,name));
 }
 function stop(){
  const active=session;if(!active)return Promise.resolve();
  if(!active.stopping){active.stopping=true;badge.disabled=true;badge.setAttribute('aria-label','Finishing Recording');
   active.stopTimer=win.setTimeout(()=>{notify('Recording','The browser took too long to finish. Saving the video collected so far.');finish(active);},5000);
   try{if(active.recorder.state!=='inactive')active.recorder.stop();else finish(active);}catch{finish(active);}
  }
  return active.finishedPromise;
 }
 async function toggleRecording(){
  if(session)return stop();if(disposed)return;if(starting)throw Error('Recording is starting.');
  if(!Recorder)throw Error('This browser does not support game video recording.');starting=true;let active;
  try{
   const image=await overlay();
   const target=await nextFrame(()=>{const out=output();draw(out,image);return out;});if(disposed)return;
   if(!target.canvas.captureStream)throw Error('This browser does not support recording a game canvas.');
   active={target,overlay:image,hudPending:false,hudNext:0,hudErrors:0,stream:target.canvas.captureStream(CAPTURE_FPS),mix:null,recorder:null,chunks:[],bytes:0,nextFrame:null,finished:false,stopping:false};
   if(audioNode?.context?.createMediaStreamDestination){
    active.mix=audioNode.context.createMediaStreamDestination();audioNode.connect(active.mix);
    for(const track of active.mix.stream.getAudioTracks())active.stream.addTrack(track);
   }
   const mimeType=['video/webm;codecs=vp8,opus','video/webm;codecs=vp8','video/webm','video/mp4'].find(type=>Recorder.isTypeSupported?.(type));
   active.recorder=new Recorder(active.stream,{...(mimeType?{mimeType}:{}),videoBitsPerSecond:CAPTURE_BITRATE});
   active.finishedPromise=new Promise(resolve=>{active.resolveFinished=resolve;});const recorder=active.recorder;session=active;badge.disabled=false;badge.setAttribute('aria-label','Stop Recording');
   recorder.addEventListener('dataavailable',e=>{if(active.finished||!e.data.size)return;active.chunks.push(e.data);active.bytes+=e.data.size;if(active.bytes>=128*1024*1024&&!active.stopping){notify('Recording','Recording stopped at the file size limit.');stop();}});
   recorder.addEventListener('stop',()=>finish(active),{once:true});
   recorder.addEventListener('error',()=>{notify('Recording','The browser stopped recording. Saving the video collected so far.');stop();});
   for(const track of active.stream.getVideoTracks())track.addEventListener('ended',()=>{if(!active.finished)stop();},{once:true});
   recorder.start(1000);showRecording(true);
   active.limitTimer=win.setTimeout(()=>{if(session===active){notify('Recording','The 10 minute recording has finished.');stop();}},600000);
  }catch(error){if(active){active.finished=true;cleanup(active);if(session===active)session=null;}showRecording(false);throw error;}
  finally{starting=false;}
 }
 // Called only after the world and first-person tools have both been rendered.
 function frame(now=win.performance.now()){
  if(disposed||!frames.size&&!session)return;
  for(const task of [...frames]){frames.delete(task);win.clearTimeout(task.timer);try{task.resolve(task.draw());}catch(error){task.reject(error);}}
  if(session&&!session.stopping&&(session.nextFrame===null||now+0.001>=session.nextFrame)){
   const active=session,interval=1000/CAPTURE_FPS;
   // Preserve fractional frame time: resetting to now would turn 24 into 20
   // frames per second on a 60 Hz display. Skip missed frames after a pause.
   active.nextFrame=active.nextFrame===null?now+interval:active.nextFrame+(Math.floor(Math.max(0,now-active.nextFrame)/interval)+1)*interval;
   try{draw(active.target,active.overlay);if(hud&&!active.hudPending&&now>=active.hudNext){active.hudPending=true;active.hudNext=now+250;hud.snapshot().then(image=>{if(session===active&&image){if(image!==active.overlay)active.hudErrors=0;active.overlay=image;}}).catch(()=>{if(session===active&&++active.hudErrors>=3){notify('Recording','The game interface stopped updating. Saving the recording collected so far; please start again.');stop();}}).finally(()=>{active.hudPending=false;});}}catch{notify('Recording','The game frame could not be captured.');stop();}
  }
 }
 badge.onclick=()=>stop();
 return{get recording(){return starting||!!session;},screenshot,toggleRecording,frame,
  destroy(){if(disposed)return;disposed=true;hud?.dispose();for(const task of frames){win.clearTimeout(task.timer);task.reject(Error('Capture closed.'));}frames.clear();stop();if(session)cleanup(session);showRecording(false);badge.remove();for(const url of urls)win.URL.revokeObjectURL(url);urls.clear();}
 };
}
