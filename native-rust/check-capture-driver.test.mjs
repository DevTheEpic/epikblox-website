import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import sharp from 'sharp';
import {captureDriver} from './check-capture-driver.mjs';

async function fixture(t){
    const root=await mkdtemp(join(tmpdir(),'epik-frame-proof-'));
    t.after(()=>rm(root,{force:true,recursive:true}));
    const cwd=join(root,'frames');const out=join(root,'results');await mkdir(cwd);await mkdir(out);
    return {root,cwd,out};
}

test('a fresh complete PNG and its helper receipt are recorded',async t=>{
    const {root,cwd,out}=await fixture(t);
    const original=await sharp({create:{width:3,height:2,channels:3,background:'#ec741f'}}).png().toBuffer();
    const helper=join(root,'sample.mjs');
    await writeFile(helper,`import {writeFile} from 'node:fs/promises';await writeFile(${JSON.stringify(join(cwd,'screenshot010.png'))},Buffer.from('${original.toString('base64')}','base64'));`);
    const d=captureDriver(out,helper,process.execPath,false);
    const result=await d.frame({target:'Fixture#123',cwd,name:'positive',timeout:2200});assert.deepEqual(result.bytes,original);
    const journal=JSON.parse(await readFile(join(out,'capture-driver.json')));
    assert.equal(journal[0].exitStatus,0);assert.equal(journal.at(-1).file,'screenshot010.png');
});

test('driver exit and stderr survive, stale and partial PNGs cannot pass',async t=>{
    const {root,cwd,out}=await fixture(t);const helper=join(root,'driver.mjs');
    await writeFile(helper,"process.stderr.write('PostMessageW denied (5)');process.exit(27);");
    const harness=captureDriver(out,helper,process.execPath,false);
    await assert.rejects(harness.frame({target:'Fixture#42',cwd,name:'bad-trigger'}),/input_driver_failure.*exit 27.*PostMessageW denied/);
    const journal=JSON.parse(await readFile(join(out,'capture-driver.json')));assert.equal(journal[0].exitStatus,27);assert.equal(journal[0].stderr,'PostMessageW denied (5)');
    await writeFile(join(cwd,'screenshot002.png'),await sharp({create:{width:2,height:2,channels:3,background:'red'}}).png().toBuffer());
    await writeFile(helper,`import {writeFile} from 'node:fs/promises';await writeFile(${JSON.stringify(join(cwd,'screenshot003.png'))},Buffer.from([137,80,78,71]));`);
    await assert.rejects(harness.frame({target:'Fixture#42',cwd,name:'stale',timeout:500}),/framebuffer_capture_failure.*No complete fresh framebuffer/);
    assert.deepEqual(await readFile(join(out,'last-incomplete-frame.bin')),Buffer.from([137,80,78,71]));
});

