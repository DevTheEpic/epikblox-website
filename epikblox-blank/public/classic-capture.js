// Browser equivalent of the native 2013 Screenshot / Record Video buttons.
// Only a user click opens the browser picker; captures never upload anywhere.
export function createClassicCapture({doc=document,settings,notify=()=>{},confirmSave=(_blob,_name,save)=>save(),mediaDevices=doc.defaultView.navigator.mediaDevices,Recorder=doc.defaultView.MediaRecorder}={}){
 const win=doc.defaultView;let busy=false,stream=null,recorder=null,disposed=false,timer=null,recorded=[],bytes=0,started=0;
 const urls=new Set(),badge=doc.createElement('button');badge.id='classic-recording';badge.type='button';badge.hidden=true;badge.setAttribute('aria-label','Stop Recording');doc.body.append(badge);
 const supported=()=>!!mediaDevices?.getDisplayMedia;
 function endStream(){for(const track of stream?.getTracks()||[])track.stop();stream=null;}
 function save(blob,name){if(disposed||!blob?.size)return;const url=win.URL.createObjectURL(blob);urls.add(url);const a=doc.createElement('a');a.href=url;a.download=name;doc.body.append(a);a.click();a.remove();win.setTimeout(()=>{win.URL.revokeObjectURL(url);urls.delete(url);},60000);}
 const filename=ext=>'EpikBlox-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+ext;
 async function select(){if(!supported())throw Error('Screen capture requires a browser with screen sharing support.');return mediaDevices.getDisplayMedia({video:{frameRate:{ideal:30,max:30}},audio:false});}
 async function screenshot(){
  if(busy||recorder)throw Error('Finish the current recording or capture first.');busy=true;let video;
  try{
   stream=await select();if(disposed)return;video=doc.createElement('video');video.srcObject=stream;video.muted=true;video.playsInline=true;await video.play();
   // Wait for a decoded frame, not only metadata. Cap waiting if sharing ends.
   await new Promise((resolve,reject)=>{let frame;const timeout=win.setTimeout(()=>{if(frame)video.cancelVideoFrameCallback?.(frame);reject(Error('No screen frame arrived. Please try again.'));},10000);const done=()=>{win.clearTimeout(timeout);resolve();};if(video.requestVideoFrameCallback)frame=video.requestVideoFrameCallback(done);else win.setTimeout(done,250);});
   if(disposed)return;const canvas=doc.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;if(!canvas.width||!canvas.height)throw Error('The shared screen did not provide an image.');canvas.getContext('2d').drawImage(video,0,0);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('The screenshot could not be saved.');save(blob,filename('png'));notify('Screenshot','Saved to your computer.');
  }catch(error){if(error.name!=='NotAllowedError'&&error.name!=='AbortError')throw error;}
  finally{video?.pause();if(video)video.srcObject=null;endStream();busy=false;}
 }
 function finish(){
  const type=recorder?.mimeType||recorded[0]?.type||'video/webm',blob=new Blob(recorded,{type});recorded=[];bytes=0;recorder=null;win.clearInterval(timer);timer=null;badge.hidden=true;endStream();
  if(disposed||!blob.size)return;const name=filename(type.includes('mp4')?'mp4':'webm');
  if(settings.value.captureMode==='save')save(blob,name);else confirmSave(blob,name,()=>save(blob,name));
 }
 function stop(){if(recorder?.state==='recording')recorder.stop();}
 async function toggleRecording(){
  if(recorder){stop();return;}if(busy)throw Error('A capture is already starting.');if(!Recorder)throw Error('Video recording is unavailable in this browser.');busy=true;
  try{
   stream=await select();if(disposed){endStream();return;}
   recorder=new Recorder(stream);recorded=[];bytes=0;started=Date.now();
   recorder.addEventListener('dataavailable',e=>{if(!e.data.size)return;recorded.push(e.data);bytes+=e.data.size;if(bytes>=128*1024*1024){notify('Recording','Recording stopped at the file size limit.');stop();}});
   recorder.addEventListener('stop',finish,{once:true});recorder.addEventListener('error',()=>{notify('Recording','Recording stopped because the browser reported an error.');stop();});
   for(const track of stream.getVideoTracks())track.addEventListener('ended',stop,{once:true});recorder.start(1000);badge.hidden=false;
   const update=()=>{const seconds=Math.floor((Date.now()-started)/1000);badge.textContent='● REC '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+'  Stop';if(seconds>=600){notify('Recording','The 10 minute recording has finished.');stop();}};update();timer=win.setInterval(update,1000);
  }catch(error){endStream();recorder=null;if(error.name!=='NotAllowedError'&&error.name!=='AbortError')throw error;}
  finally{busy=false;}
 }
 badge.onclick=()=>stop();
 return{get recording(){return !!recorder;},screenshot,toggleRecording,
  destroy(){disposed=true;stop();endStream();win.clearInterval(timer);badge.remove();for(const url of urls)win.URL.revokeObjectURL(url);urls.clear();}
 };
}
