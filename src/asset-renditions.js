import {Buffer} from 'node:buffer';
import {deflateSync, inflateSync} from 'node:zlib';
import {encodePNG} from './clothing-png.js';

const pngChannels = {0:1, 2:3, 3:1, 4:2, 6:4};
const adam7 = [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];
const crc = Array.from({length:256}, (_, n) => {
  for (let i=0;i<8;i++) n = (n>>>1) ^ ((n&1) ? 0xedb88320 : 0);
  return n>>>0;
});

function chunk(name, data) {
  const result = Buffer.allocUnsafe(data.length+12);
  result.writeUInt32BE(data.length);
  result.write(name,4,4,'ascii');
  data.copy(result,8);
  let value = 0xffffffff;
  for (let i=4;i<result.length-4;i++) value = (value>>>8) ^ crc[(value^result[i])&255];
  result.writeUInt32BE((value ^ 0xffffffff)>>>0,result.length-4);
  return result;
}

function paeth(a,b,c) {
  const p = a+b-c, left = Math.abs(p-a), up = Math.abs(p-b), diagonal = Math.abs(p-c);
  return left<=up && left<=diagonal ? a : up<=diagonal ? b : c;
}

function unfilter(row, prior, step, filter) {
  if (!filter) return;
  for (let i=0;i<row.length;i++) {
    const a = i>=step ? row[i-step] : 0, b = prior?.[i] || 0;
    if (filter===1) row[i]+=a;
    else if (filter===2) row[i]+=b;
    else if (filter===3) row[i]+=(a+b)>>>1;
    else if (filter===4) row[i]+=paeth(a,b,i>=step ? prior?.[i-step] || 0 : 0);
    else throw Error('Unexpected PNG scanline filter');
  }
}

function colorAt(row, x, color, depth, palette, alpha, pixels, dest, clearHidden) {
  const start=x*pngChannels[color];
  const max=(1<<depth)-1;
  const sample=i=>depth===16 ? row.readUInt16BE((start+i)*2) : depth===8 ? row[start+i] :
    (row[((start+i)*depth)>>>3]>>(8-depth-((start+i)*depth%8))) & max;
  const byte=x=>Math.round(x*255/max);
  let opacity=255;
  if (color===3) {
    const i=sample(0);
    if (i*3+3>palette.length) throw Error('Stored PNG has an invalid palette index');
    palette.copy(pixels,dest,i*3,i*3+3);
    opacity=alpha?.[i] ?? 255;
  } else if (color===0 || color===4) {
    const gray=sample(0);
    pixels.fill(byte(gray),dest,dest+3);
    if (color===4) opacity=byte(sample(1));
    else if (alpha && gray===alpha.readUInt16BE(0)) opacity=0;
  } else {
    for (let i=0;i<3;i++) pixels[dest+i]=byte(sample(i));
    if (color===6) opacity=byte(sample(3));
    else if (alpha && [0,1,2].every(i=>sample(i)===alpha.readUInt16BE(i*2))) opacity=0;
  }
  pixels[dest+3]=opacity;
  if (!opacity && clearHidden) pixels.fill(0,dest,dest+3);
}

function nativeAlphaImage(source, header, pixels, width, height) {
  let w=width, h=height;
  for (;;) {
    const raw=Buffer.allocUnsafe((w*4+1)*h);
    for (let y=0;y<h;y++) {
      let out=y*(w*4+1);
      raw[out++]=1;
      const row=Math.floor((y+.5)*height/h)*width;
      let previous=-1;
      for (let x=0;x<w;x++) {
        const start=(row+Math.floor((x+.5)*width/w))*4;
        for(let c=0;c<4;c++)raw[out++]=pixels[start+c]-(previous<0 ? 0 : pixels[previous+c]);
        previous=start;
      }
    }
    const ihdr=Buffer.from(header);
    ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=6;ihdr[12]=0;
    const bytes=Buffer.concat([source.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
    if (bytes.length<=524288) return bytes;
    const scale=Math.min(.9,.95*Math.sqrt(524288/bytes.length));
    w=Math.max(1,Math.floor(w*scale));h=Math.max(1,Math.floor(h*scale));
  }
}

async function imageRendition(source, preview) {
  const chunks=[], idat=[], header=source.subarray(16,29);
  let palette,alpha;
  for (let pos=8;pos<source.length;) {
    const size=source.readUInt32BE(pos), type=source.toString('ascii',pos+4,pos+8);
    const data=source.subarray(pos+8,pos+8+size);
    if (type==='IDAT') idat.push(data);
    if (type==='PLTE') palette=data;
    if (type==='tRNS') alpha=data;
    if (['IHDR','PLTE','tRNS'].includes(type) || ({sRGB:1,gAMA:4,cHRM:32})[type]===size)
      chunks.push(source.subarray(pos,pos+12+size));
    pos+=size+12;
  }
  const width=header.readUInt32BE(0), height=header.readUInt32BE(4), depth=header[8], color=header[9];
  const expandAlpha=!preview && (color===4 || !!alpha);
  const ratio=preview ? Math.min(1,256/Math.max(width,height)) : 1;
  const w=Math.max(1,Math.round(width*ratio)), h=Math.max(1,Math.round(height*ratio));
  const pixels=(preview || expandAlpha) ? Buffer.alloc(w*h*4) : null;
  const passes=(header[12] ? adam7 : [[0,0,1,1]]).map(([x,y,dx,dy])=>{
    const cols=Math.max(0,Math.ceil((width-x)/dx)), rows=Math.max(0,Math.ceil((height-y)/dy));
    return {x,y,dx,dy,cols,rows,stride:Math.ceil(cols*pngChannels[color]*depth/8)};
  }).filter(pass=>pass.cols && pass.rows);
  const expected=passes.reduce((n,p)=>n+(p.stride+1)*p.rows,0);
  const compressed=Buffer.concat(idat);
  const inflated=inflateSync(compressed,{maxOutputLength:expected,info:true});
  const raw=inflated.buffer;
  if (raw.length!==expected) throw Error('Invalid stored PNG pixel length');
  const bpp=Math.ceil(pngChannels[color]*depth/8);
  const previewRows=preview ? new Map(Array.from({length:h},(_,y)=>[Math.floor((y+.5)*height/h),y])) : null;
  let pos=0;
  for (const pass of passes) {
    let prior;
    for (let y=0;y<pass.rows;y++) {
      const filter=raw[pos],row=raw.subarray(pos+1,pos+1+pass.stride);
      unfilter(row,prior,bpp,filter);
      raw[pos]=0;
      if (preview) {
        const dstY=previewRows.get(pass.y+y*pass.dy);
        if (dstY!==undefined) for (let dstX=0;dstX<w;dstX++) {
          const x=(Math.floor((dstX+.5)*width/w)-pass.x)/pass.dx;
          if (Number.isInteger(x) && x>=0 && x<pass.cols) colorAt(row,x,color,depth,palette,alpha,pixels,(dstY*w+dstX)*4,true);
        }
      } else if (expandAlpha) {
        let offset=((pass.y+y*pass.dy)*width+pass.x)*4;
        for(let x=0;x<pass.cols;x++,offset+=4*pass.dx) colorAt(row,x,color,depth,palette,alpha,pixels,offset,false);
      }
      prior=row;
      pos+=pass.stride+1;
    }
  }
  if (expandAlpha) return nativeAlphaImage(source,header,pixels,width,height);
  if (preview) {
    const bytes=Buffer.from(await encodePNG({width:w,height:h,pixels}));
    if (!bytes.equals(source)) return bytes;
    return Buffer.concat([bytes.subarray(0,33),chunk('sRGB',Buffer.from([0])),bytes.subarray(33)]);
  }
  const wrap=data=>Buffer.concat([source.subarray(0,8),...chunks,chunk('IDAT',data),chunk('IEND',Buffer.alloc(0))]);
  let encoded=deflateSync(raw,{level:6}), bytes=wrap(encoded);
  if (bytes.length>524288) {
    encoded=Buffer.from(compressed.subarray(0,inflated.engine.bytesWritten));
    bytes=wrap(encoded);
  }
  if (bytes.equals(source)) {
    const flags = (((encoded[1]>>>6)+1)&3)<<6;
    encoded[1]=flags+((31-((encoded[0]*256+flags)%31))%31);
    bytes=wrap(encoded);
  }
  return bytes;
}

function soundRendition(source, asset, preview) {
  let samples;
  for (let pos=12;pos+8<=source.length;) {
    const size=source.readUInt32LE(pos+4);
    if (source.toString('ascii',pos,pos+4)==='data') {samples=source.subarray(pos+8,pos+8+size);break;}
    pos+=8+size+(size&1);
  }
  const {sampleRate,channels,bitsPerSample}=asset;
  const frames=samples.length/(channels*bitsPerSample/8);
  const outChannels=preview ? 1 : channels, budget=5*1024*1024-46;
  const bits=preview ? 8 : (bitsPerSample===8 && frames*channels*2>budget ? 8 : 16);
  const step=bits*outChannels/8;
  const rate=preview ? 8000 : Math.min(sampleRate, Math.floor(Math.floor(budget/step)*sampleRate/frames));
  const count=preview ? Math.min(8*rate,Math.max(1,Math.ceil(frames*rate/sampleRate))) :
    Math.max(1,Math.round(frames*rate/sampleRate));
  const size=count*step;
  const bytes=Buffer.alloc(46+size+(size%2),0);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(18,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(outChannels,22);
  bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*step,28);bytes.writeUInt16LE(step,32);bytes.writeUInt16LE(bits,34);
  bytes.write('data',38);bytes.writeUInt32LE(size,42);
  if (preview) {
    for (let i=0;i<count;i++) {
      const first=Math.floor(i*sampleRate/rate),last=Math.min(frames,Math.max(first+1,Math.floor((i+1)*sampleRate/rate)));
      let sum=0;
      for (let j=first*channels;j<last*channels;j++) sum+=bitsPerSample===16 ? samples.readInt16LE(j*2)/256+128 : samples[j];
      bytes[46+i]=Math.min(255,Math.round(sum/((last-first)*channels)));
    }
  } else if (rate===sampleRate && bits===bitsPerSample) {
    samples.copy(bytes,46);
  } else {
    for (let i=0;i<count;i++) {
      const first=Math.min(frames-1,Math.floor(i*sampleRate/rate))*channels;
      for (let c=0;c<channels;c++) {
        const index=first+c;
        if (bits===16) bytes.writeInt16LE(bitsPerSample===16 ? samples.readInt16LE(index*2) :
          (samples[index]-128)*256,46+i*step+c*2);
        else bytes[46+i*step+c]=samples[index];
      }
    }
  }
  if (!bytes.equals(source)) return bytes;
  const compact=Buffer.concat([bytes.subarray(0,36),bytes.subarray(38)]);
  compact.writeUInt32LE(16,16);compact.writeUInt32LE(compact.length-8,4);
  return compact;
}

function meshRendition(source, asset) {
  const text=source.toString('ascii');
  const vectors=[];
  for (const match of text.matchAll(/\[([^\]]+)\]/g)) {
    const coords=match[1].split(',').map(s=>{
      const number=Number(s);
      const shortest=[String(number),number.toExponential()].map(v=>v.replace(/^(-?)0\./,'$1.').replace('e+','e'));
      return shortest[0].length<=shortest[1].length ? shortest[0] : shortest[1];
    });
    vectors.push('['+coords.join(',')+']');
  }
  const bytes=Buffer.from('version 1.00\n'+asset.triangles+'\n'+vectors.join(''));
  if (bytes.equals(source)) bytes[bytes.indexOf(10,13)]=9;
  return bytes;
}

export async function assetRendition(source, asset, preview) {
  if (asset.type==='image') return imageRendition(source,preview);
  if (asset.type==='sound') return soundRendition(source,asset,preview);
  if (asset.type==='mesh' && !preview) return meshRendition(source,asset);
  throw Error('Unsupported asset rendition.');
}
