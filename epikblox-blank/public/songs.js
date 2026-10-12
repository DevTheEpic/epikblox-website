export const SONG_MAX_BYTES=10*1024*1024;
export const SONG_ID_PATTERN=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const SONG_TEXT=/^[A-Za-z0-9 _.'()!&,-]*$/;
export const isUserSongId=value=>typeof value==='string'&&SONG_ID_PATTERN.test(value);
export const songAudioUrl=id=>'/api/catalog/songs/'+id+'/audio';

export function inspectSongFile(bytes){
  if(!bytes||bytes.length<1024)return 'Upload an MP3 file.';
  if(bytes.length>SONG_MAX_BYTES)return 'The song must be 10 MB or smaller.';
  let start=0;
  if(bytes[0]===0x49&&bytes[1]===0x44&&bytes[2]===0x33)start=10+(((bytes[6]&127)<<21)|((bytes[7]&127)<<14)|((bytes[8]&127)<<7)|(bytes[9]&127));
  const end=Math.min(bytes.length-3,start+65536);
  for(let i=start;i<end;i++){
    if(bytes[i]!==0xff||(bytes[i+1]&0xe0)!==0xe0)continue;
    if((bytes[i+1]&0x18)===0x08||(bytes[i+1]&0x06)!==0x02)continue;
    const rate=bytes[i+2]>>4,sample=(bytes[i+2]>>2)&3;
    if(rate===15||rate===0||sample===3)continue;
    return null;
  }
  return 'That file does not look like a valid MP3.';
}
