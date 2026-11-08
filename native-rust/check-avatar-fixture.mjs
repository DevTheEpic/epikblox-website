import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const wearableKinds = new Set(['shirt', 'pants', 'tshirt', 'accessory']);
const maxBytes = 8 * 1024 * 1024;

function cleanProfile(raw) {
    const {username, face, equippedItems, bodyColors} = raw.profile;
    assert(Array.isArray(equippedItems) && equippedItems.length <= 64);
    const items = raw.items.filter(i => equippedItems.includes(i._id) && idPattern.test(i._id) && wearableKinds.has(i.kind))
        .map(({_id, kind, attach, fit, name}) => ({_id, kind, attach, fit, name}));
    return {profile:{username, face, equippedItems, bodyColors}, items};
}
const suffix = item => item.kind === 'accessory' ? 'model' : 'image';
const filename = item => item._id + (item.kind === 'accessory' ? '.glb' : '.png');
const route = item => '/api/catalog/creations/' + item._id + '/' + suffix(item);

async function get(path) {
        const response = await fetch('https://epikblox-website.onrender.com'+path, {signal:AbortSignal.timeout(90000),redirect:'error'});
        assert(response.ok, path+' HTTP '+response.status);
        const chunks=[]; let length=0;
        for await(const bytes of response.body){length+=bytes.length;assert(length<=maxBytes);chunks.push(bytes);}
        return Buffer.concat(chunks);
    }

// Retain a byte-for-byte copy of publicly visible items, without session cookies
// or unrelated account metadata. The fixture is separate from package assets.
async function capture(username, directory) {
    assert(/^[a-zA-Z0-9_]{1,32}$/.test(username));
    await mkdir(directory,{recursive:true});
    const look=cleanProfile(JSON.parse(await get('/api/avatar-profile?user='+encodeURIComponent(username))));
    await writeFile(join(directory,'profile.json'), JSON.stringify(look,null,2));
    const files=[];
    for(const item of look.items) {
        const bytes=await get(route(item));
        await writeFile(join(directory,filename(item)),bytes);
        files.push({id:item._id,kind:item.kind,bytes:bytes.length,sha256:sha(bytes)});
    }
    await writeFile(join(directory,'manifest.json'),JSON.stringify(files,null,2));
    return files;
}

async function capturePinned(directory, assetsDirectory) {
    const fixture=fileURLToPath(new URL('./test-fixtures/avatar-freeze/',import.meta.url));
    const profile=await readFile(join(fixture,'profile.json'));
    const manifest=JSON.parse(await readFile(join(fixture,'manifest.json'),'utf8'));
    const {items}=cleanProfile(JSON.parse(profile));
    await mkdir(directory,{recursive:true});
    for(const expected of manifest) {
        const item=items.find(v=>v._id===expected.id);
        const builtin=expected.kind==='builtin';
        assert(builtin ? /^[a-z0-9-]+$/.test(expected.id) : item&&item.kind===expected.kind,'Invalid diagnostic fixture');
        const target=join(directory,builtin?expected.id+'.glb':filename(item));
        const matches=b=>b.length===expected.bytes && sha(b)===expected.sha256;
        let bytes;
        if(builtin) bytes=await readFile(join(assetsDirectory,'accessories',expected.id+'.glb'));
        else {
            try { bytes=await readFile(target); } catch(error){ if(error.code!=='ENOENT')throw error;}
            if(!bytes||!matches(bytes)) bytes=await get(route(item));
        }
        assert(matches(bytes),'Archived asset hash mismatch: '+expected.id+'; use the retained original or update the comparison explicitly.');
        await writeFile(target,bytes);
    }
    await writeFile(join(directory,'profile.json'),profile);
    await writeFile(join(directory,'manifest.json'),JSON.stringify(manifest,null,2));
    return manifest;
}

export async function avatarFixture(directory) {
    const look=cleanProfile(JSON.parse(await readFile(join(directory,'profile.json'),'utf8')));
    const bytes=new Map();
    const items=look.items;
    const builtin=look.profile.equippedItems.filter(id=>['2026-epikblox-visor','cone','cheez-hat','teapot-hat'].includes(id));
    const unknown=look.profile.equippedItems.filter(id=>!builtin.includes(id)&&!items.some(asset=>asset._id===id));
    for(const item of items) {
        const buffer=await readFile(join(directory,filename(item)));
        assert(buffer.length>0 && buffer.length<=maxBytes);bytes.set(route(item),buffer);
    }
    let archived=[];
    try{archived=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;}
    for(const item of items) {
        const record=archived.find(entry=>entry.id===item._id);
        if(archived.length)assert(record && sha(bytes.get(route(item)))===record.sha256,'Fixture bytes changed for '+item._id);
    }
    let ids=look.profile.equippedItems;
    const cases=new Map([
        ['full',ids],
        ['default',[]],
        ['body-only',[]],
        ['clothing-only',items.filter(i=>i.kind!=='accessory').map(i=>i._id)],
        ...builtin.map(id=>['only-'+id,[id]]),
        ...items.map(item=>['only-'+item.kind+'-'+item._id,[item._id]]),
    ]);
    const custom=items.find(i=>i.kind==='accessory');
    if(custom){cases.set('delayed-accessory',ids);cases.set('failed-accessory',ids);}
    let active='',release,gate,waiting=false;
    const hits=new Set();
    let profileHits=0;
    return {
        cases,unknown,colors:look.profile.bodyColors,
        summary:[...items.map(i=>({id:i._id,name:i.name,bytes:bytes.get(route(i)).length,sha256:sha(bytes.get(route(i)))})),...archived.filter(i=>i.kind==='builtin')],
        select(label){active=label;ids=cases.get(label);assert(ids);hits.clear();profileHits=0;waiting=false;
            gate=undefined;release=undefined;
            if(label==='delayed-accessory')gate=new Promise(done=>{release=done;});},
        waiting(){return waiting;},
        release(){release?.();},
        allRequested(){return profileHits>0 && items.filter(i=>ids.includes(i._id)).every(i=>hits.has(route(i)));},
        counts(){return {profiles:profileHits,assets:[...hits]};},
        async respond(path){
            if(path==='/api/avatar-profile') {profileHits++;return Response.json({profile:{...look.profile,equippedItems:ids},items:items.filter(i=>ids.includes(i._id))});}
            const asset=bytes.get(path);
            if(asset){
                if(custom && path===route(custom)){
                    if(active==='delayed-accessory'){waiting=true;try {await Promise.race([gate,delay(12000)]);}finally {waiting=false;}}
                    if(active==='failed-accessory'){hits.add(path);return Response.json({error:'Test asset temporarily unavailable'},{status:503});}
                }
                await delay(450);hits.add(path);return new Response(asset,{headers:{'content-type':path.endsWith('/model')?'model/gltf-binary':'image/png'}});}
            return null;
        },
    };
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
    const pinned=process.argv[2]==='--pinned';
    assert((pinned && [4,5].includes(process.argv.length)) || (!pinned && process.argv.length===4),
        'Usage: node check-avatar-fixture.mjs --pinned <output> [runtime-assets-directory] | <public-username> <output>');
    const result=pinned?await capturePinned(resolve(process.argv[3]),resolve(process.argv[4]||fileURLToPath(new URL('./assets/',import.meta.url)))):await capture(process.argv[2],resolve(process.argv[3]));
    console.log(JSON.stringify(result));
}
