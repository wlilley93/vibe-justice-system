import {it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {execa} from 'execa';
import {acquireOriginalSnapshot} from '../src/publication/projectionSource.js';
let repo:string;
const git=(args:string[])=>execa('/usr/bin/git',['-C',repo,...args]);
beforeEach(async()=>{repo=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-source-'));await git(['init','-q']);await git(['config','user.name','Fixture']);await git(['config','user.email','fixture@example.invalid']);});
afterEach(()=>fs.rmSync(repo,{recursive:true,force:true}));
async function commit(){await git(['add','.']);await git(['commit','-qm','fixture']);return (await git(['rev-parse','HEAD'])).stdout;}
const metadata=(sourceCommit:string)=>({sourceCommit,actor:'migration-worker',custodian:'protected-court',createdAt:'2026-09-23T00:00:00.000Z'});
it('archives the complete committed tree despite checkout changes and export attributes',async()=>{
 fs.writeFileSync(path.join(repo,'.gitattributes'),'secret export-ignore\nraw export-subst\n');
 fs.writeFileSync(path.join(repo,'secret'),'original\r\n');fs.writeFileSync(path.join(repo,'raw'),Buffer.from([0,255,128]));
 const source=await commit();fs.writeFileSync(path.join(repo,'secret'),'changed');fs.writeFileSync(path.join(repo,'untracked'),'excluded');
 const result=await acquireOriginalSnapshot(repo,metadata(source));
 expect(result.inventory.map(e=>e.path)).toEqual(['.gitattributes','raw','secret']);
 expect(Buffer.from(result.archive.files.find(e=>e.path==='secret')!.base64,'base64').toString()).toBe('original\r\n');
 expect(Buffer.from(result.archive.files.find(e=>e.path==='raw')!.base64,'base64')).toEqual(Buffer.from([0,255,128]));
 expect(result.tree).toBe((await git(['rev-parse',source+'^{tree}'])).stdout);
 expect(fs.readFileSync(path.join(repo,'secret'),'utf8')).toBe('changed');
});
it('ignores replacement commits and requires the exact original commit',async()=>{
 fs.writeFileSync(path.join(repo,'record'),'original');const original=await commit();
 fs.writeFileSync(path.join(repo,'record'),'replacement');const replacement=await commit();await git(['replace',original,replacement]);
 const result=await acquireOriginalSnapshot(repo,metadata(original));
 expect(Buffer.from(result.archive.files[0].base64,'base64').toString()).toBe('original');
 await expect(acquireOriginalSnapshot(repo,metadata('HEAD'))).rejects.toThrow('Exact source');
 await expect(acquireOriginalSnapshot(repo,metadata('0'.repeat(40)))).rejects.toThrow();
});
it('rejects symlinks rather than omitting original entries',async()=>{
 fs.symlinkSync('missing',path.join(repo,'link'));const source=await commit();
 await expect(acquireOriginalSnapshot(repo,metadata(source))).rejects.toThrow('Unsupported source');
});
