import {describe,it,expect,beforeEach,afterEach,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setRoot} from '../src/paths.js';
import {fileRuling,lookup,readIndex,readJudgment} from '../src/court/store.js';
import {atomicJson} from '../src/court/transaction.js';
import {runAppeal} from '../src/appeal.js';
import {appeal} from '../src/court/bench.js';
import {enactOverturn} from '../src/kernel/bridge.js';
vi.mock('../src/court/bench.js',()=>({appeal:vi.fn()}));
vi.mock('../src/llm/provider.js',()=>({loadConfig:()=>({}),getProvider:async()=>({})}));
vi.mock('../src/kernel/bridge.js',()=>({kernelAllocator:vi.fn(),enactOverturn:vi.fn()}));
let dir:string;const packetHash='a'.repeat(64),trace='b'.repeat(64);
beforeEach(async()=>{
 dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-appeal-'));setRoot(dir);
 atomicJson(path.join(dir,'.justice/book.json'),[]);
 atomicJson(path.join(dir,'.court/cases',packetHash+'.json'),{evidence:'original evidence'});
 atomicJson(path.join(dir,'.court/traces',trace+'.json'),{finding:'original trace'});
 await fileRuling({allocate:async()=>'[2026] TST 1'},'first-instance','key','matter',{
  question:'Question',facts:'private reference',ruling:'original',reasoning:'original reasons',lawApplied:['SPEC-LAW'],execution:{packetHash,trace,verified:true,method:'jev'}
 });
 vi.mocked(enactOverturn).mockImplementation(async()=>{atomicJson(path.join(dir,'.justice/book.json'),['supersession']);return '[2026] TST 2';});
});
afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});vi.clearAllMocks();});
describe('appeal continuity',()=>{
 it('provides original evidence and trace and retains an upheld record',async()=>{
  vi.mocked(appeal).mockResolvedValue({upheld:true,ruling:'original',reasoning:'upheld'});
  expect((await runAppeal('[2026] TST 1','challenge')).upheld).toBe(true);
  const original=vi.mocked(appeal).mock.calls[0][3];
  expect(original.facts).toContain('original evidence');expect(original.trace).toContain('original trace');
  expect(original.reasoning).toBe('original reasons');expect(lookup('key')?.citation).toBe('[2026] TST 1');
  expect(enactOverturn).not.toHaveBeenCalled();
 });
 it('preserves and supersedes the original record atomically',async()=>{
  vi.mocked(appeal).mockResolvedValue({upheld:false,ruling:'replacement',reasoning:'new reasons'});
  expect((await runAppeal('[2026] TST 1','challenge')).replacement).toBe('[2026] TST 2');
  expect(lookup('key')?.ruling).toBe('replacement');expect(lookup('key')?.execution?.packetHash).toBe(packetHash);
  const old=readJudgment(readIndex()[0].file)!;expect(old.status).toBe('overturned:[2026] TST 2');expect(old.ruling).toBe('original');
 });
 it('leaves an appeal pending when the reasoning provider fails',async()=>{
  vi.mocked(appeal).mockRejectedValue(new Error('Provider unavailable'));
  await expect(runAppeal('[2026] TST 1','challenge')).rejects.toMatchObject({code:8});
  expect(enactOverturn).not.toHaveBeenCalled();expect(lookup('key')?.citation).toBe('[2026] TST 1');
 });
 it('rolls back a failing overturn and refuses missing original evidence',async()=>{
  vi.mocked(appeal).mockResolvedValue({upheld:false,ruling:'replacement',reasoning:'new reasons'});
  vi.mocked(enactOverturn).mockImplementation(async()=>{atomicJson(path.join(dir,'.justice/book.json'),['partial']);throw new Error('kernel failed');});
  await expect(runAppeal('[2026] TST 1','challenge')).rejects.toMatchObject({code:8,message:'Appeal remains pending: kernel failed'});
  expect(JSON.parse(fs.readFileSync(path.join(dir,'.justice/book.json'),'utf8'))).toEqual([]);
  expect(lookup('key')?.citation).toBe('[2026] TST 1');
  fs.rmSync(path.join(dir,'.court/cases',packetHash+'.json'));
  await expect(runAppeal('[2026] TST 1','challenge')).rejects.toMatchObject({code:8});
 });
});
