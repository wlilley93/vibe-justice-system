// Private runtime records must never ride into the public surface by being
// tracked before an ignore rule exists. "Tracked and also ignored" is the exact
// signature of that mistake: on 2026-09-25 five files under .court/ (a bench log
// and four opinion fixtures) were tracked although the ignore rules already
// excluded those paths, so every archive of the tree carried them.
import {it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
it('tracks no file the ignore rules exclude from the public surface',()=>{
  let listed:string;
  try{listed=execFileSync('git',['ls-files','-i','-c','--exclude-standard'],{cwd:repo,encoding:'utf8',stdio:['ignore','pipe','ignore']});}
  catch{return;} // an exported candidate has no history to assert against
  expect(listed.trim()===''?[]:listed.trim().split('\n')).toEqual([]);
});
