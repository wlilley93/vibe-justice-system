import {it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {executableDigest} from '../src/adjudication/executable.js';

it('pins executable bytes and dependency manifests independently of installation path and runtime records',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-executable-'));
 const a=path.join(root,'a','src'),b=path.join(root,'b','src');
 try{
  for(const dir of [a,b]){fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'engine.ts'),'export const version=1;');}
  const original=executableDigest(a);expect(executableDigest(b)).toBe(original);
  fs.writeFileSync(path.join(a,'runtime.json'),'private new case');expect(executableDigest(a)).toBe(original);
  fs.writeFileSync(path.join(a,'engine.ts'),'export const version=2;');expect(executableDigest(a)).not.toBe(original);
  fs.writeFileSync(path.join(a,'engine.ts'),'export const version=1;');
  fs.writeFileSync(path.join(a,'..','package-lock.json'),'changed dependencies');expect(executableDigest(a)).not.toBe(original);
  fs.rmSync(path.join(a,'..','package-lock.json'));expect(executableDigest(a)).toBe(original);
  fs.symlinkSync(path.join(b,'engine.ts'),path.join(a,'linked.ts'));expect(()=>executableDigest(a)).toThrow('links');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
