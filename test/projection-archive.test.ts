import {it,expect,beforeEach,afterEach,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {root,setRoot} from '../src/paths.js';
import {withLock} from '../src/lock.js';
import {hash} from '../src/adjudication/types.js';
import {createOriginalArchive,validateOriginalArchive,persistOriginalArchive,readOriginalArchive} from '../src/publication/projectionArchive.js';
let directory:string,prior:string;
beforeEach(()=>{prior=root();directory=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-original-custody-'));fs.chmodSync(directory,0o700);setRoot(directory);});
afterEach(()=>{vi.restoreAllMocks();setRoot(prior);fs.rmSync(directory,{recursive:true,force:true});});
const metadata={actor:'migration-worker',custodian:'protected-court',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'};
const fixture=()=>createOriginalArchive([{path:'.justice/INDEX.md',bytes:Buffer.from('original\r\n')},{path:'law/raw.bin',bytes:Buffer.from([0,255,128,13,10])}],metadata);
it('retains byte-exact originals and digests in an exclusive private archive',async()=>{
 const f=fixture();await withLock('archive',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest));
 const saved=readOriginalArchive(directory,f.digest,f.inventory);
 expect(Buffer.from(saved.files.find(x=>x.path==='law/raw.bin')!.base64,'base64')).toEqual(Buffer.from([0,255,128,13,10]));
 expect(Buffer.from(saved.files.find(x=>x.path==='.justice/INDEX.md')!.base64,'base64').toString()).toBe('original\r\n');
 const file=path.join(directory,f.digest+'.json'),before=fs.statSync(file);
 expect(before.mode&0o777).toBe(0o400);
 await withLock('retry',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest));
 expect(fs.statSync(file).ino).toBe(before.ino);expect(fs.statSync(file).mtimeMs).toBe(before.mtimeMs);
});
it.each(['bytes','file digest','omission','extra file','duplicate file','duplicate inventory','noncanonical base64','archive digest'])(
 'rejects altered custody evidence: %s',change=>{
 const f=fixture(),a=structuredClone(f.archive),inventory=structuredClone(f.inventory);
 if(change==='bytes')a.files[0].base64=Buffer.from('different').toString('base64');
 if(change==='file digest')a.files[0].sha256='f'.repeat(64);
 if(change==='omission')a.files.pop();
 if(change==='extra file')a.files.push({...a.files[0],path:'extra'});
 if(change==='duplicate file')a.files.push(a.files[0]);
 if(change==='duplicate inventory')inventory.push(inventory[0]);
 if(change==='noncanonical base64')a.files[0].base64+='\n';
 expect(()=>validateOriginalArchive(a,inventory,change==='archive digest'?'0'.repeat(64):hash(a))).toThrow();
});
it.each(['../outside','/absolute','a//b','a/./b','a/../b','a\\b','a\0b'])('rejects unsafe archive path %j',name=>{
 expect(()=>createOriginalArchive([{path:name,bytes:Buffer.from('x')}],metadata)).toThrow();
});
it.each(['actor','custodian'])('requires a named %s',field=>{
 expect(()=>createOriginalArchive([{path:'record',bytes:Buffer.from('x')}],{...metadata,[field]:'  '})).toThrow();
});
it('requires the court lock and private storage; refuses symlink destinations',async()=>{
 const f=fixture();expect(()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest)).toThrow('must own');
 fs.chmodSync(directory,0o755);
 await expect(withLock('public directory',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest))).rejects.toThrow('Protected');
 fs.chmodSync(directory,0o700);const link=path.join(directory,'link');fs.symlinkSync(directory,link);
 await expect(withLock('symlink directory',async()=>persistOriginalArchive(link,f.archive,f.inventory,f.digest))).rejects.toThrow('Protected');
 fs.symlinkSync(path.join(directory,'absent'),path.join(directory,f.digest+'.json'));
 await expect(withLock('symlink archive',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest))).rejects.toThrow('Immutable');
 expect(fs.lstatSync(path.join(directory,f.digest+'.json')).isSymbolicLink()).toBe(true);
});
it('never replaces an existing corrupted archive',async()=>{
 const f=fixture(),file=path.join(directory,f.digest+'.json');fs.writeFileSync(file,'{}',{mode:0o400});
 await expect(withLock('corruption',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest))).rejects.toThrow();
 expect(fs.readFileSync(file,'utf8')).toBe('{}');
});
it('does not report an interrupted staging write as a committed archive',async()=>{
 const f=fixture();vi.spyOn(fs,'linkSync').mockImplementationOnce(()=>{throw new Error('interrupted publish');});
 await expect(withLock('interrupted',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest))).rejects.toThrow('interrupted');
 expect(fs.existsSync(path.join(directory,f.digest+'.json'))).toBe(false);
 fs.writeFileSync(path.join(directory,'.staging-orphan'),JSON.stringify(f.archive),{mode:0o400});
 expect(()=>readOriginalArchive(directory,f.digest,f.inventory)).toThrow();
 await withLock('retry',async()=>persistOriginalArchive(directory,f.archive,f.inventory,f.digest));
 expect(fs.existsSync(path.join(directory,'.staging-orphan'))).toBe(true);
});
