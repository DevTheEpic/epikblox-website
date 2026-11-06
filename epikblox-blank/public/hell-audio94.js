export const HOLLOW_MIX95=.38;
export const WIND94='/assets/horror94/hollow-wind.mp3';
export async function createHellAudio94(listener,{signal,fetcher=fetch}={}){
 const context=listener?.context;if(!context)return {resume(){},step(){},mute(){},dispose(){}};
 const mix=context.createGain();mix.gain.value=HOLLOW_MIX95;mix.connect(listener.gain);let disposed=false,wind;const voices=new Set();
 const noise=context.createBuffer(1,Math.ceil(context.sampleRate*.22),context.sampleRate),samples=noise.getChannelData(0);for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*Math.exp(-i/samples.length*5);
 const resume=()=>{if(!disposed&&context.state==='suspended')void context.resume().catch(()=>{});};
 // Decode asynchronously; blocked or missing audio never blocks the maze/exit.
 void(async()=>{try{const r=await fetcher(WIND94,{signal});if(!r.ok)throw Error('Wind unavailable');const buffer=await context.decodeAudioData(await r.arrayBuffer());if(disposed||signal?.aborted)return;wind=context.createBufferSource();wind.buffer=buffer;wind.loop=true;wind.connect(mix);wind.start();}catch{}})();
 return {resume,step(){if(disposed||context.state!=='running')return;const src=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain(),now=context.currentTime;src.buffer=noise;src.playbackRate.value=.65+Math.random()*.25;filter.type='lowpass';filter.frequency.value=470+Math.random()*160;filter.Q.value=2.3;gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.34,now+.015);gain.gain.exponentialRampToValueAtTime(.0001,now+.3);src.connect(filter);filter.connect(gain);gain.connect(mix);voices.add(src);src.onended=()=>{voices.delete(src);src.disconnect();filter.disconnect();gain.disconnect();};src.start();src.stop(now+.34);},mute(value){if(!disposed)mix.gain.setTargetAtTime(value?0:HOLLOW_MIX95,context.currentTime,.05);},get playing(){return !!wind&&!disposed;},dispose(){if(disposed)return;disposed=true;wind?.stop();wind?.disconnect();for(const s of voices){try{s.stop();}catch{}s.disconnect();}voices.clear();mix.disconnect();}};
}
