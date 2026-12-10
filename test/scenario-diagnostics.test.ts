import {beforeEach,afterEach,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setRoot} from '../src/paths.js';
import {diagnoseScenarios,runScenarioDiagnostics} from '../src/adjudication/scenarioDiagnostics.js';
import {scenarioDiagnostics} from '../src/adjudication/scenarioCorpus.js';
import {seed} from '../src/adjudication/procedures.js';
import {DEFAULT_POLICY,type Answer,type Question} from '../src/adjudication/types.js';
import {type DecisionClient} from '../src/adjudication/jev.js';
import {ReportSchema} from '../src/adjudication/qualification.js';
import {previouslyExposedBases} from '../src/adjudication/evaluationRun.js';
let root:string;
beforeEach(()=>{
 root=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-diagnostics-'));setRoot(root);
 fs.mkdirSync(path.join(root,'law'));fs.writeFileSync(path.join(root,'law/genesis.md'),'Fixture');
 fs.writeFileSync(path.join(root,'vjs.config.json'),JSON.stringify({provider:'mock',citationCourtCode:'TST'}));
});
afterEach(()=>fs.rmSync(root,{recursive:true,force:true}));
function answer(q:Question,key:string):Answer{
 if(q.type==='noul')return {type:'noul',noul:1};
 const keys=q.type==='choice'?Object.keys(q.criteria):q.criteria.map((_,i)=>String(i));
 const probabilities=Object.fromEntries(keys.map(k=>[k,k===key?1:0]));
 return q.type==='choice'?{type:'choice',choice:key,confidence:1,probabilities}:{type:'score',score:Number(key),confidence:1,probabilities};
}
function client():DecisionClient{return {model:'jev-1.13.0',async ask(_state,questions){return {model:this.model,inputTokens:10,ms:1,
 answers:Object.fromEntries(Object.entries(questions).map(([id,q])=>[id,answer(q,id==='intake'?'scope':'yes')]))};}};}
it('records calls and full graph traces, counts semantic bases, and cannot qualify',async()=>{
 const r=await diagnoseScenarios(seed('scope'),client(),DEFAULT_POLICY);
 const cases=scenarioDiagnostics('scope');
 expect(r.rows).toHaveLength(cases.length);
 expect(r.summary.semanticBases).toBe(new Set(cases.map(t=>t.baseId)).size);
 expect(r.summary.basesWithBindingErrors).toBeGreaterThan(0); // deliberately always-positive client
 expect(r.summary.variantDisagreements).toBe(0);
 expect(r.summary.providerFailures).toBe(0);
 const row=r.rows.find(r=>r.trace)!;
 expect(row.trace!.entries.length).toBeGreaterThan(0);
 expect(row.calls[0].response!.answers.intake.type).toBe('choice');
 expect(row.calls[0].state).toHaveProperty('record');
 expect(ReportSchema.safeParse(r).success).toBe(false);
 expect(fs.existsSync(path.join(root,'.court/procedures'))).toBe(false);
 expect(fs.existsSync(path.join(root,'.justice/book.json'))).toBe(false);
});
it('turns provider failures into referrals without persisting exception secrets',async()=>{
 const c=client();c.ask=async()=>{throw new Error('PRIVATE-KEY-FIXTURE');};
 const r=await diagnoseScenarios(seed('scope'),c,DEFAULT_POLICY);
 expect(r.summary.providerFailures).toBeGreaterThan(0);
 expect(r.rows.every(r=>r.actual==='refer')).toBe(true);
 expect(JSON.stringify(r)).not.toContain('PRIVATE-KEY-FIXTURE');
});
it('reserves all exposed bases before the first call and writes a private completed report',async()=>{
 const c=client(),ask=c.ask;let calls=0;
 c.ask=async(...args)=>{calls++;expect(previouslyExposedBases().length).toBe(new Set(scenarioDiagnostics('scope').map(t=>t.baseId)).size);return ask.apply(c,args);};
 const result=await runScenarioDiagnostics(seed('scope'),c,DEFAULT_POLICY);
 expect(calls).toBeGreaterThan(0);
 const r=JSON.parse(fs.readFileSync(result.report,'utf8'));
 expect(r.status).toBe('completed');expect(r.summary).toEqual(result.summary);
 expect(fs.statSync(result.report).mode&0o777).toBe(0o600);
});
it('propagates checkpoint failures and rejects unpinned models before sending',async()=>{
 await expect(diagnoseScenarios(seed('scope'),client(),DEFAULT_POLICY,()=>{throw new Error('disk failed');})).rejects.toThrow('disk failed');
 const c=client();c.model='jev-latest';c.ask=async()=>{throw new Error('must not send');};
 await expect(runScenarioDiagnostics(seed('scope'),c,DEFAULT_POLICY)).rejects.toThrow('pinned');
 expect(fs.existsSync(path.join(root,'.court'))).toBe(false);
});
it('leaves a pending exposure checkpoint when a run is interrupted by model drift',async()=>{
 const c=client();c.ask=async()=>{c.model='jev-1.14.0';throw new Error('changed');};
 await expect(runScenarioDiagnostics(seed('scope'),c,DEFAULT_POLICY)).rejects.toThrow('inputs changed');
 const dir=path.join(root,'.court/evaluations/diagnostics');
 const r=JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0]),'utf8'));
 expect(r.status).toBe('pending');expect(r.rows.every((r:any)=>r.status==='scheduled')).toBe(true);
 expect(previouslyExposedBases().length).toBe(new Set(scenarioDiagnostics('scope').map(t=>t.baseId)).size);
});
