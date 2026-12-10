import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {setRoot} from '../src/paths.js';
import {fileRuling,interimAllocator,lookup,readIndex} from '../src/court/store.js';
import {jurisdiction,jurisdictionOfCitation,codeOverride} from '../src/jurisdiction.js';
import {loadConfig} from '../src/llm/provider.js';
import {supremeEligible} from '../src/appeal.js';
let dir:string;
const input={question:'q',facts:'f',ruling:'r',reasoning:'why',lawApplied:[]};
beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-juris-'));setRoot(dir);delete process.env.VJS_JURISDICTION;
  fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'mock',model:'m',citationCourtCode:'JEL',jellytot:{leanAndGate:false,jurisdictions:'court/jurisdictions.json'}}));
  fs.mkdirSync(path.join(dir,'court'));
  fs.writeFileSync(path.join(dir,'court/jurisdictions.json'),JSON.stringify({court:'T',orgKey:'ORG',supremeCode:'JSC',jurisdictions:{ORG:{code:'JEL',folder:dir},'P-DEL-3':{code:'D3',folder:path.join(dir,'p3')},'P-DEL-7':{code:'LXB',folder:'/x',linked:{wrapper:'/x/bin/vjs',root:'/x'}}}}));
});
afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});delete process.env.VJS_JURISDICTION;});
describe('one court, many jurisdictions',()=>{
  it('defaults to the organisation and switches series by jurisdiction',()=>{
    expect(codeOverride()).toBe('JEL'); expect(loadConfig().citationCourtCode).toBe('JEL');
    process.env.VJS_JURISDICTION='P-DEL-3'; expect(loadConfig().citationCourtCode).toBe('D3');
    process.env.VJS_JURISDICTION='LXB'; expect(jurisdiction()?.key).toBe('P-DEL-7'); expect(jurisdiction()?.linked).toBeTruthy();
    process.env.VJS_JURISDICTION='NOPE'; expect(()=>jurisdiction()).toThrow(/Unknown jurisdiction/);
  });
  it('numbers each series on its own in one citator and files under the series folder',async()=>{
    const a=await fileRuling(interimAllocator('JEL'),'first-instance','jellytot:org:a','m',input);
    const b=await fileRuling(interimAllocator('D3'),'first-instance','jellytot:p-del-3:b','m',input);
    const c=await fileRuling(interimAllocator('D3'),'appeals-court','jellytot:p-del-3:c','m',input);
    expect([a.citation,b.citation,c.citation]).toEqual(['[2026] JEL 1','[2026] D3 1','[2026] D3 2'].map(x=>x.replace('2026',String(new Date().getFullYear()))));
    expect(b.file).toBe(path.join('judgments','first-instance','D3','001-jellytot-p-del-3-b.md'));
    expect(readIndex()).toHaveLength(3); expect(lookup('jellytot:p-del-3:b')?.citation).toBe(b.citation);
    expect(jurisdictionOfCitation(c.citation)).toBe('P-DEL-3');
    expect(supremeEligible(c.citation,'appeals-court')).toBe(true); expect(supremeEligible(b.citation,'first-instance')).toBe(false);
  });
});
import {recordedOpinion} from '../src/court/recorded.js';
import {opinionWordCount,OPINION_WORD_LIMIT} from '../src/court/opinion.js';
describe('recorded decisions',()=>{
  it('keeps short decisions whole and shortens long ones at sentence boundaries within the limit',()=>{
    expect(recordedOpinion('Use A.','Court')).toMatchObject({ruling:'Use A.',shortened:false});
    const long=Array.from({length:30},(_,i)=>`Sentence ${i} has exactly seven words here.`).join(' ');
    const op=recordedOpinion(long,'Court');
    expect(op.shortened).toBe(true); expect(opinionWordCount(op)).toBeLessThanOrEqual(OPINION_WORD_LIMIT);
    expect(op.ruling.endsWith('.')).toBe(true); expect(long.startsWith(op.ruling)).toBe(true);
  });
});
import {markSuperseded} from '../src/court/store.js';
describe('supersession',()=>{
  it('records partial supersession without ending the ruling, and full supersession by status',async()=>{
    const a=await fileRuling(interimAllocator('D3'),'recorded','jellytot:p-del-3:a','m',input);
    const b=await fileRuling(interimAllocator('D3'),'recorded','jellytot:p-del-3:b','m',input);
    expect(markSuperseded(a.citation,b.citation,'Item 1').changed).toBe(true);
    expect(markSuperseded(a.citation,b.citation,'Item 1').changed).toBe(false);
    const src=fs.readFileSync(path.join(dir,'.justice',a.file),'utf8');
    expect(src).toMatch(/^status: standing$/m); expect(src).toContain(`## Superseded in part\n- Item 1 — superseded by ${b.citation}\n`);
    expect(lookup('jellytot:p-del-3:a')?.citation).toBe(a.citation);
    markSuperseded(a.citation,b.citation); expect(fs.readFileSync(path.join(dir,'.justice',a.file),'utf8')).toMatch(new RegExp(`^status: superseded:\\[`,'m'));
    expect(()=>markSuperseded(a.citation,'[2026] D3 99')).toThrow(/not found/);
  });
});
