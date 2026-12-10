import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {acquire,withLock} from '../src/lock.js';
import {root,setRoot} from '../src/paths.js';

let directory:string,previous:string;
beforeEach(()=>{previous=root();directory=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-lock-test-'));setRoot(directory);});
afterEach(()=>{setRoot(previous);fs.rmSync(directory,{recursive:true,force:true});});
describe('court lock exclusion',()=>{
 it.each(['missing','malformed','dead-owner'])('does not steal a %s owner lock',async kind=>{
  const lock=path.join(directory,'.court-lock');fs.mkdirSync(lock);
  if(kind!=='missing')fs.writeFileSync(path.join(lock,'owner.json'),kind==='malformed'?'invalid':JSON.stringify({pid:2147483647,host:os.hostname(),cmd:'interrupted',at:new Date().toISOString()}));
  const before=fs.statSync(lock).ino;
  await expect(acquire('contender')).rejects.toThrow();
  expect(fs.statSync(lock).ino).toBe(before);
 });
 it('admits only one simultaneous contender and permits acquisition after release',async()=>{
  const outcomes=await Promise.allSettled([acquire('first'),acquire('second')]);
  expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  for(const outcome of outcomes)if(outcome.status==='fulfilled')outcome.value.release();
  const next=await acquire('next');next.release();
 });
 it('releases after a failed operation and removes exit listeners',async()=>{
  const listeners=process.listenerCount('exit');
  await expect(withLock('failure',async()=>{throw new Error('operation failed');})).rejects.toThrow('operation failed');
  expect(fs.existsSync(path.join(directory,'.court-lock'))).toBe(false);
  expect(process.listenerCount('exit')).toBe(listeners);
  const lock=await acquire('next');lock.release();lock.release();
  expect(process.listenerCount('exit')).toBe(listeners);
 });
});
