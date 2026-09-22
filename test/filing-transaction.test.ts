import {describe,it,expect,beforeEach,afterEach,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setRoot} from '../src/paths.js';
import {fileRuling,lookup} from '../src/court/store.js';
import {recoverFilings,atomicJson} from '../src/court/transaction.js';
import {enact} from '../src/kernel/enact.js';
import {leanAvailable} from '../src/lean/runner.js';
import {execa} from 'execa';
vi.mock('../src/lean/runner.js',()=>({leanAvailable:vi.fn(async()=>false)}));
vi.mock('execa',()=>({execa:vi.fn()}));
let root:string;
beforeEach(()=>{root=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-journal-'));setRoot(root);for(const d of ['.justice','lean/Vjs','law'])fs.mkdirSync(path.join(root,d),{recursive:true});fs.writeFileSync(path.join(root,'.justice/book.json'),'[]');fs.writeFileSync(path.join(root,'vjs.config.json'),JSON.stringify({citationCourtCode:'TST'}));});
afterEach(()=>{fs.rmSync(root,{recursive:true,force:true});vi.clearAllMocks();});
const input={question:'question',facts:'facts\n\n## Ruling\nmalicious heading',ruling:'actual ruling',reasoning:'actual reasons',lawApplied:['SPEC-LAW']};
const entry={year:2026,ordinal:1,slug:'testRuling',kind:'ruling' as const,rule:{type:'free' as const},entrenched:false,supersedes:null,authority:{type:'derived' as const,parent:{year:2026,ordinal:1}},title:'test',summary:'test'};
describe('verified filing',()=>{
  it('missing Lean cannot provisionally enact',async()=>{
    vi.mocked(leanAvailable).mockResolvedValue(false);
    expect((await enact(entry)).ok).toBe(false);expect(fs.readFileSync(path.join(root,'.justice/book.json'),'utf8')).toBe('[]');
    expect(fs.existsSync(path.join(root,'record'))).toBe(false);
  });
  it('a thrown build timeout rolls back the ledger and generated sources',async()=>{
    vi.mocked(leanAvailable).mockResolvedValue(true);vi.mocked(execa).mockRejectedValue(new Error('timeout'));
    expect((await enact(entry)).ok).toBe(false);expect(fs.readFileSync(path.join(root,'.justice/book.json'),'utf8')).toBe('[]');
    expect(fs.existsSync(path.join(root,'lean/Vjs/Book.lean'))).toBe(false);
  });
  it('rolls back an allocator that mutated the book and failed',async()=>{
    await expect(fileRuling({allocate:async()=>{fs.writeFileSync(path.join(root,'.justice/book.json'),'[1]');throw new Error('failed');}},'first-instance','key','matter',input)).rejects.toThrow('failed');
    expect(fs.readFileSync(path.join(root,'.justice/book.json'),'utf8')).toBe('[]');expect(lookup('key')).toBeNull();
  });
  it('recovers an interrupted filing before the record can be read',()=>{
    atomicJson(path.join(root,'.court/filing-journal.json'),{phase:'prepared',before:{'.justice/book.json':Buffer.from('[]').toString('base64')}});
    fs.writeFileSync(path.join(root,'.justice/INDEX.md'),'partial');expect(()=>lookup('key')).toThrow('recovery');
    recoverFilings();expect(fs.existsSync(path.join(root,'.justice/INDEX.md'))).toBe(false);expect(lookup('key')).toBeNull();
  });
  it('round-trips the actual ruling despite headings in the submitted facts',async()=>{
    await fileRuling({allocate:async()=>'[2026] TST 1'},'first-instance','key','matter',input);
    expect(lookup('key')?.ruling).toBe('actual ruling');expect(lookup('key')?.lawApplied).toEqual(['SPEC-LAW']);
  });
});
