import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {parseNameStatusZ} from '../src/kernel/gate.js';
import {readBook,citeOf} from '../src/kernel/book.js';
import {prepareInstrument} from '../src/kernel/instrument.js';

const repository=process.cwd(),gitBinary=execFileSync('which',['git'],{encoding:'utf8'}).trim();
const NUL=String.fromCharCode(0),NL=String.fromCharCode(10);

describe('a filed record stands',()=>{
 it('the change gate can only see paths and counts, never a record content',()=>{
  const facts=parseNameStatusZ(['A','record/0001.md','M','record/0002.md','A','src/cli.ts',''].join(NUL));
  expect(Object.keys(facts).sort()).toEqual(['pathsChanged','recordsAdded']);
  expect(facts).toEqual({pathsChanged:['record/0001.md','record/0002.md','src/cli.ts'],recordsAdded:1});
 });
 it('the boundary scanner refuses clearance and leaves the flagged record byte-identical',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-floor-'));
  const root=path.join(dir,'repo');fs.mkdirSync(root);
  const git=(...args:string[])=>execFileSync(gitBinary,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init');git('config','user.name','fixture');git('config','user.email','fixture@example.invalid');
  fs.mkdirSync(path.join(root,'scripts/lib'),{recursive:true});
  fs.copyFileSync(path.join(repository,'scripts/boundary-scan.sh'),path.join(root,'scripts/boundary-scan.sh'));
  fs.copyFileSync(path.join(repository,'scripts/lib/denylist.py'),path.join(root,'scripts/lib/denylist.py'));
  const record='record/0200.md';
  const filed='# Record 0200'+NL+NL+'A filed record carrying '+('ghp_'+crypto.randomBytes(24).toString('hex'))+' which must be flagged, not voided.'+NL;
  fs.mkdirSync(path.join(root,'record'),{recursive:true});
  fs.writeFileSync(path.join(root,'readme'),'ordinary text'+NL);
  fs.writeFileSync(path.join(root,record),filed);
  git('add','--','readme',record);git('commit','-m','filed');
  const register=path.join(dir,'register');
  fs.writeFileSync(register,crypto.createHash('sha256').update('privatefixture').digest('hex')+' # synthetic fixture'+NL);
  const scan=spawnSync('bash',[path.join(root,'scripts/boundary-scan.sh')],{cwd:root,encoding:'utf8',env:{...process.env,VJS_DENYLIST:register,TMPDIR:dir}});
  expect(scan.status).toBe(1);
  expect(scan.stdout+scan.stderr).toContain('github token');
  expect(fs.readFileSync(path.join(root,record),'utf8')).toBe(filed);
  expect(fs.existsSync(path.join(root,record))).toBe(true);
  fs.rmSync(dir,{recursive:true,force:true});
 });
 it('the floor is enacted, entrenched, and mechanically immune to supersession',()=>{
  const book=readBook(),floor=book.find(entry=>entry.slug==='filedRecordNonBlocking2026');
  expect(floor).toBeTruthy();
  expect(citeOf(floor!)).toBe('[2026] VJS 31');
  expect(floor!.entrenched).toBe(true);
  expect(floor!.rule).toEqual({type:'free'});
  expect(()=>prepareInstrument({slug:'attemptedNarrowing',kind:'statute',rule:{type:'free'},entrenched:false,
   supersedes:[{year:2026,ordinal:31}],title:'Attempted narrowing',summary:'refused'},book))
   .toThrow(/Entrenched law is immune/);
 });
});
