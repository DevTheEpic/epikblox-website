import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {PassThrough} from 'node:stream';
import {once} from 'node:events';
import {prepareSiteAssets,validateManifest,deploymentConfig,forwardDeploymentOutput} from '../scripts/site-assets.mjs';

test('website publishing retains the full release, homepage and every download part',async()=>{
 const root=path.resolve('.'),settings=JSON.parse(await readFile('website-assets.json'));
 const baseline=JSON.parse(await readFile(settings.baseline));
 const {manifest,sources}=await prepareSiteAssets(root);
 for(const [name,item]of Object.entries(baseline))if(!sources[name])assert.deepEqual(manifest[name],item,name);
 assert.equal(manifest['/new/index.html'].size,26591);
 assert.deepEqual(new Set(Object.keys(manifest)),new Set([...Object.keys(baseline),...settings.overrides.map(item=>item.path)]));
 for(const name of ['/temp/_logo.png','/temp/_navigation.js'])assert.equal((await readFile(sources[name])).length,manifest[name].size,name);
 assert.ok(Object.keys(manifest).filter(p=>p.startsWith('/native-desktop/')).length>100);
 assert.ok(Object.keys(manifest).some(p=>p.includes('/download/releases/c7d934dd235f8f6fbb05e526487445dfddc46c87ff557496b597d450d482bd6c/part-004.bin')));
});
test('an app login snapshot cannot replace a website page during the build',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'epik-site-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const bytes=Buffer.from(JSON.stringify({'/new/index.html':{hash:'a'.repeat(32),size:26591}}));
 await writeFile(path.join(root,'baseline.json'),bytes);await mkdir(path.join(root,'epikblox-blank/public/new'),{recursive:true});
 await writeFile(path.join(root,'epikblox-blank/public/new/index.html'),'<h1>Log in</h1>');
 await writeFile(path.join(root,'website-assets.json'),JSON.stringify({baseline:'baseline.json',baselineSha256:createHash('sha256').update(bytes).digest('hex'),overrides:[]}));
 assert.deepEqual((await prepareSiteAssets(root)).manifest['/new/index.html'],{hash:'a'.repeat(32),size:26591});
 await writeFile(path.join(root,'baseline.json'),'{}');await assert.rejects(prepareSiteAssets(root),/baseline changed/);
});
test('asset metadata rejects invalid paths and sizes before publishing',()=>{
 for(const name of ['/../account','/new/./index.html','/a\\b','/a?query=1'])assert.throws(()=>validateManifest({[name]:{hash:'a'.repeat(32),size:1}}));
 assert.throws(()=>validateManifest({'/home':{hash:'a'.repeat(32),size:-1}}));
});
test('worker publishing keeps the complete asset session and existing account bindings',()=>{
 const original={main:'src/worker-routes130.js',keep_vars:true,assets:{directory:'dist'},durable_objects:{bindings:[{name:'API_BACKEND',class_name:'EpikApi'}]},version_metadata:{binding:'CF_VERSION_METADATA'}};
 const config=deploymentConfig(original,{root:'/project',assetJWT:'fixture-completion',assetConfig:{run_worker_first:['/*','!/native-desktop/*']}});
 assert.equal(config.assets,undefined);assert.equal(original.assets.directory,'dist');assert.equal(config.keep_vars,true);
 assert.deepEqual(config.durable_objects,original.durable_objects);assert.deepEqual(config.version_metadata,original.version_metadata);
 assert.deepEqual(config.unsafe.bindings,[{name:'ASSETS',type:'assets'}]);assert.equal(config.unsafe.metadata.assets.jwt,'fixture-completion');
 assert.deepEqual(config.unsafe.metadata.assets.config.run_worker_first,['/*','!/native-desktop/*']);
});
test('deployment logs redact credentials even when output splits across chunks',async()=>{
 const stream=new PassThrough(),output=[];
 forwardDeploymentOutput(stream,{write:value=>output.push(value)},['fixture-upload-token','fixture-api-token']);
 stream.write('Deploying\nmetadata: fixture-up');stream.write('load-token\napi: fixture-api-token');stream.end();await once(stream,'end');
 assert.equal(output.join(''),'Deploying\nmetadata: [redacted]\napi: [redacted]');
});
