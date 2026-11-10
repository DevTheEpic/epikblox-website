const signature=[137,80,78,71,13,10,26,10];
const channels={0:1,2:3,3:1,4:2,6:4};
const depths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let bit=0;bit<8;bit++)i=(i>>>1)^((i&1)?0xedb88320:0);
  return i>>>0;
});
const bad=message=>{throw Error('Invalid PNG. '+message);};
const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');

async function checkScanlines(chunks,rows) {
  const reader=new Blob(chunks).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let row=0, column=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done)break;
      let pos=0;
      while(pos<value.length){
        if(row===rows.length)bad('Pixel data exceeds its dimensions.');
        if(column===0 && value[pos]>4)bad('Unknown row filter.');
        const count=Math.min(rows[row]-column,value.length-pos);
        column+=count;
        pos+=count;
        if(column===rows[row]){row++;column=0;}
      }
    }
  } catch(error) {
    await reader.cancel().catch(()=>{});
    throw Error('Invalid PNG pixel data. '+error.message);
  } finally {
    reader.releaseLock();
  }
  if(row!==rows.length || column!==0)bad('Truncated pixel data.');
}

async function checkMetadata(bytes,name) {
  const nullAt=bytes.indexOf(0);
  if(nullAt<1 || nullAt>79)bad('Malformed '+name+' keyword.');
  let start=nullAt+1;
  if(name==='iTXt'){
    const flag=bytes[start++];
    if((flag!==0 && flag!==1) || bytes[start++]!==0)bad('Invalid international text encoding.');
    for(let i=0;i<2;i++){
      const end=bytes.indexOf(0,start);
      if(end<0)bad('Malformed international text.');
      start=end+1;
    }
    if(flag===0)return bytes.length-start;
  }else if(bytes[start++]!==0)bad('Unsupported metadata compression.');
  if(start>=bytes.length)bad('Missing compressed metadata.');
  const reader=new Blob([bytes.subarray(start)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let size=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.length)>262144)bad('A compressed metadata chunk exceeds 256 KiB.');
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return size;
}
async function verify(bytes,budget) {
  if(bytes.length<45 || bytes.length>524288 || signature.some((n,i)=>bytes[i]!==n))bad('Expected a PNG of up to 512 KiB.');
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let width=0,height=0,depth,type,interlace,offset=8,closed=false,end=false,palette=0,transparency=false;
  const chunks=[];
  let count=0;
  while(offset<bytes.length){
    if(++count>4096)bad("Too many image chunks.");
    if(end || offset+12>bytes.length)bad('Trailing or truncated chunks.');
    const size=data.getUint32(offset),start=offset+8,stop=start+size;
    if(stop+4>bytes.length)bad('Truncated chunk.');
    const name=String.fromCharCode(...bytes.subarray(offset+4,start));
    if(!/^[A-Za-z]{4}$/.test(name) || (bytes[offset+6]&32))bad('Invalid chunk type.');
    let crc=0xffffffff;
    for(let n=offset+4;n<stop;n++)crc=(crc>>>8)^crcTable[(crc^bytes[n])&255];
    if(((crc^0xffffffff)>>>0)!==data.getUint32(stop))bad('Checksum failed for '+name+'.');
    if(name==='IHDR'){
      if(width || size!==13 || offset!==8)bad('Invalid image header.');
      width=data.getUint32(start);height=data.getUint32(start+4);
      depth=bytes[start+8];type=bytes[start+9];interlace=bytes[start+12];
      if(!width||!height||width>2048||height>2048||!depths[type]?.includes(depth)||
          bytes[start+10]!==0||bytes[start+11]!==0||interlace>1)bad('Unsupported dimensions, color depth or encoding.');
    }else if(!width)bad('Missing image header.');
    else if(name==='PLTE'){
      if(palette||chunks.length||!size||size%3||size>768||[0,4].includes(type))bad('Invalid palette.');
      palette=size/3;
      if(type===3 && palette>(1<<depth))bad('Palette exceeds color depth.');
    }else if(name==='tRNS'){
      if(transparency||chunks.length||!((type===0 && size===2)||(type===2 && size===6)||(type===3 && size>0 && size<=palette)))bad('Invalid transparency chunk.');
      transparency=true;
    }else if(name==='IDAT'){
      if(closed || type===3 && !palette)bad('Invalid image data sequence.');
      chunks.push(bytes.subarray(start,stop));
    }else if(name==='IEND'){
      if(!chunks.length||size)bad('Invalid image ending.');
      end=true;
    }else{
      if(['acTL','fcTL','fdAT'].includes(name))bad('Animated PNGs are unsupported.');
      if(['iCCP','zTXt','iTXt'].includes(name) && (budget.metadata+=await checkMetadata(bytes.subarray(start,stop),name))>1048576)
        bad('Place image metadata exceeds 1 MiB.');
      if(!(bytes[offset+4]&32))bad('Unknown required chunk '+name+'.');
    }
    if(chunks.length && name!=='IDAT')closed=true;
    offset=stop+4;
  }
  if(!end)bad('Missing IEND.');
  const passes=interlace?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
  const rows=[];
  for(const [x,y,dx,dy] of passes){
    const w=Math.ceil((width-x)/dx),h=Math.ceil((height-y)/dy);
    if(w<=0 || h<=0)continue;
    const row=1+Math.ceil(w*channels[type]*depth/8);
    for(let i=0;i<h;i++)rows.push(row);
  }
  if ((budget.pixelBytes+=rows.reduce((sum,n)=>sum+n,0))>67108864)bad("Decoded place images exceed 64 MiB.");
  await checkScanlines(chunks,rows);
  return {width,height};
}

export function verifyAssetPng(bytes) {
  return verify(bytes,{pixelBytes:0,metadata:0});
}

export async function verifyClassicImages(images) {
  const budget={pixelBytes:0,metadata:0};
  for(const [id,encoded] of Object.entries(images)){
    const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
    const actual=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
    if(actual!==id)bad('Image bytes do not match their asset reference.');
    await verify(bytes,budget);
  }
}
