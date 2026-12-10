import {it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {root,setRoot} from '../src/paths.js';
import {leanAvailable,buildAll,checkFile} from '../src/lean/runner.js';
import {evaluateGate} from '../src/kernel/gate.js';
import {renderBook,renderExamples} from '../src/kernel/book.js';

it('keeps a hook index out of Lake dependency Git commands',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-hook-env-')),beforeRoot=root();
 const git=(cwd:string,...args:string[])=>execFileSync('git',args,{cwd,stdio:'pipe'});
 try{
  const caller=path.join(dir,'caller'),dependency=path.join(dir,'dependency'),bin=path.join(dir,'bin');
  for(const p of [caller,dependency,bin,path.join(dir,'lean','Vjs'),path.join(dir,'.justice')])fs.mkdirSync(p,{recursive:true});
  for(const p of [caller,dependency]){git(p,'init');fs.writeFileSync(path.join(p,'content'),'fixture');git(p,'add','content');}
  const index=path.join(caller,'.git','index'),original=fs.readFileSync(index);
  fs.writeFileSync(path.join(dependency,'new-content'),'dependency change');
  fs.writeFileSync(path.join(dir,'.justice','book.json'),'[]');
  // Fake only the Lean executable. Its dependency operation is real Git: with
  // leaked GIT_INDEX_FILE it would overwrite the caller's staging state.
  const script=`#!${process.execPath}\nconst {execFileSync}=require('node:child_process');\nif(Object.keys(process.env).some(k=>k.startsWith('GIT_')))process.exit(9);\nexecFileSync('git',['-C',${JSON.stringify(dependency)},'add','new-content']);\nconsole.log('Vps.Verdict.allow');\n`;
  fs.writeFileSync(path.join(bin,'lake'),script,{mode:0o755});
  vi.stubEnv('PATH',bin+path.delimiter+process.env.PATH);
  vi.stubEnv('GIT_INDEX_FILE',index);vi.stubEnv('GIT_WORK_TREE',caller);vi.stubEnv('GIT_DIR',path.join(caller,'.git'));
  setRoot(dir);
  // The gate judges only by generated Lean that is what the ledger renders (record/0205).
  fs.writeFileSync(path.join(dir,'lean','Vjs','Book.lean'),renderBook([]));
  fs.writeFileSync(path.join(dir,'lean','Vjs','Examples.lean'),renderExamples([]));
  expect(await leanAvailable()).toBe(true);
  expect((await buildAll()).ok).toBe(true);
  expect((await checkFile('Vjs/Fixture.lean')).ok).toBe(true);
  expect((await evaluateGate({pathsChanged:[],recordsAdded:0})).allow).toBe(true);
  expect(fs.readFileSync(index)).toEqual(original);
 }finally{vi.unstubAllEnvs();setRoot(beforeRoot);fs.rmSync(dir,{recursive:true,force:true});}
});
