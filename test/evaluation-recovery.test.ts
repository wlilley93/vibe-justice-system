import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvaluationJournal} from '../src/adjudication/evaluationJournal.js';
import {EvaluationManifestSchema,validateEvaluationResume,previouslyExposedBases} from '../src/adjudication/evaluationRun.js';
import {root,setRoot} from '../src/paths.js';
import {qualificationCorpus} from '../src/adjudication/qualificationCorpus.js';
import {sentinelCases,sentinelIds} from '../src/adjudication/corpus.js';
import {seed} from '../src/adjudication/procedures.js';
import {binding} from '../src/adjudication/engine.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
fixtureJurisdiction();

let dir:string;
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-evaluation-recovery-'));});
afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}));
const pin='a'.repeat(64),parse=(v:unknown)=>{if(typeof v!=='string')throw new Error('Invalid saved value');return v;};
it('reuses completed model results and preserves measured time across recovery',async()=>{
 let time=100,calls=0;const file=path.join(dir,'checkpoint.json');
 const j=new EvaluationJournal(file,pin,()=>time);
 expect(await j.step('traditional-opinion','traditional',async()=>{calls++;time+=25;return 'opinion';},parse)).toBe('opinion');
 const resumed=new EvaluationJournal(file,pin,()=>time);
 expect(await resumed.step('traditional-opinion','traditional',async()=>{calls++;return 'new answer';},parse)).toBe('opinion');
 expect(calls).toBe(1);expect(resumed.elapsed('traditional')).toBe(25);
});
it('counts failed attempts and retains only redacted failure categories',async()=>{
 let time=0;const file=path.join(dir,'checkpoint.json'),j=new EvaluationJournal(file,pin,()=>time);
 await expect(j.step('jev-filing','jev',async()=>{time+=30;throw new Error('Lean failure with private evidence');},parse)).rejects.toThrow();
 const resumed=new EvaluationJournal(file,pin,()=>time);
 await resumed.step('jev-filing','jev',async()=>{time+=20;return 'filed';},parse);
 expect(resumed.elapsed('jev')).toBe(50);
 const raw=fs.readFileSync(file,'utf8');expect(raw).toContain('verification');expect(raw).not.toContain('private evidence');
});
it('marks an interrupted Jev decision for referral and charges elapsed downtime once',()=>{
 const file=path.join(dir,'checkpoint.json');
 fs.writeFileSync(file,JSON.stringify({version:1,pin,results:{},charges:[],failures:[],active:{step:'jev-decision',leg:'jev',startedAt:100}}));
 const j=new EvaluationJournal(file,pin,()=>1000);
 expect(j.interruptedDecision()).toBe(true);expect(j.elapsed('jev')).toBe(900);
 expect(new EvaluationJournal(file,pin,()=>2000).elapsed('jev')).toBe(900);
});
it('rejects changed bindings, malformed checkpoints and cross-leg steps',async()=>{
 const file=path.join(dir,'checkpoint.json'),j=new EvaluationJournal(file,pin);
 expect(()=>new EvaluationJournal(file,'b'.repeat(64))).toThrow('binding');
 await expect(j.step('jev-decision','traditional',async()=>'',parse)).rejects.toThrow('another leg');
 fs.writeFileSync(file,JSON.stringify({version:1,pin,results:{invented:'x'},charges:[],failures:[]}));
 expect(()=>new EvaluationJournal(file,pin)).toThrow();
});

function fixture(){
 const procedure=seed('scope'),model='jev-1.13.0',policy=DEFAULT_POLICY;
 const baseline={provider:'cli' as const,requestedModel:'fixture-1',observedModels:['fixture-1']};
 const {development,holdout,population}=qualificationCorpus('scope',3,4,'recovery-fixture');
 const frozenAt='2026-09-22T00:00:00.000Z';
 const manifest=EvaluationManifestSchema.parse({version:1,procedure,model,baseline,policy,population,developmentCount:3,holdoutCount:4,
  developmentBases:development.map(c=>c.baseId),salt:'recovery-fixture',frozenAt,corpusDigest:hash({development,holdout}),runtime:'frozen-runtime'});
 const test=sentinelCases('scope')[0],b=binding(procedure,policy,model);
 const row={baseId:test.baseId,packetHash:hash(test.packet),split:test.split,expected:test.expected,actual:test.expected,
  exactHit:false,mechanical:false,jevTotalMs:20,traditionalTotalMs:100,verifiedFiling:true,binding:b,baseline};
 const report={version:2 as const,binding:b,model,procedureHash:hash(procedure),baseline,developmentBases:manifest.developmentBases,
  frozenAt,startedAt:frozenAt,rows:[row],mandatorySentinels:sentinelIds('scope')};
 return {manifest,report,id:hash(manifest)};
}
it('reconstructs the exact untouched remainder without development or threshold selection',()=>{
 const {manifest,report,id}=fixture();
 const result=validateEvaluationResume(id,manifest,report,'frozen-runtime');
 expect(result.tests).toHaveLength(9);expect(result.report.rows).toHaveLength(1);
 expect(result.manifest.procedure.threshold).toBe(manifest.procedure.threshold);
});
it('excludes previously exposed substantive cases without merely renaming them',()=>{
 const first=qualificationCorpus('scope',3,4,'same-seed');
 const exposed=new Set([...first.development,...first.holdout].map(c=>c.baseId));
 const next=qualificationCorpus('scope',3,4,'same-seed',exposed);
 expect([...next.development,...next.holdout].some(c=>exposed.has(c.baseId))).toBe(false);
 expect(next).toEqual(qualificationCorpus('scope',3,4,'same-seed',exposed));
});
it('collects prior development, completed, failed and interrupted cases for exclusion',()=>{
 const prior=root();setRoot(dir);
 try{
  const run=path.join(dir,'.court/evaluations','a'.repeat(64));fs.mkdirSync(path.join(run,'cases','b'.repeat(64)),{recursive:true});
  fs.writeFileSync(path.join(run,'development.json'),JSON.stringify({bases:['before-freeze']}));
  fs.writeFileSync(path.join(run,'manifest.json'),JSON.stringify({developmentBases:['development']}));
  fs.writeFileSync(path.join(run,'report.json'),JSON.stringify({rows:[{baseId:'completed'}]}));
  fs.writeFileSync(path.join(run,'failure.json'),JSON.stringify({baseId:'failed'}));
  expect(previouslyExposedBases()).toEqual(['b'.repeat(64),'before-freeze','completed','development','failed'].sort());
 }finally{setRoot(prior);}
});
it('rejects runtime drift, changed corpus seeds and altered or reordered completed rows',()=>{
 const {manifest,report,id}=fixture();
 expect(()=>validateEvaluationResume(id,manifest,report,'new-runtime')).toThrow('runtime');
 expect(()=>validateEvaluationResume(id,{...manifest,salt:'new'},report,'frozen-runtime')).toThrow('digest');
 for(const row of [{...report.rows[0],baseId:'other'},{...report.rows[0],expected:'other'},{...report.rows[0],verifiedFiling:false}])
  expect(()=>validateEvaluationResume(id,manifest,{...report,rows:[row]},'frozen-runtime')).toThrow('prefix');
});
it('excludes nested diagnostic cases including planned and repeated observations from fresh holdouts',()=>{
 const prior=root();setRoot(dir);
 try{
  const original=qualificationCorpus('scope',3,4,'nested-exposure');
  const exposed=[...original.development,...original.holdout].map(c=>c.baseId);
  const nested=path.join(dir,'.court/evaluations/diagnostics/experiment/repetition');
  fs.mkdirSync(nested,{recursive:true});
  fs.writeFileSync(path.join(nested,'report.json'),JSON.stringify({status:'pending',qualification:false,
   cases:exposed.map(baseId=>({baseId})),rows:[{baseId:exposed[0]},{baseId:exposed[0]}]}));
  expect(previouslyExposedBases()).toEqual([...new Set(exposed)].sort());
  const next=qualificationCorpus('scope',3,4,'nested-exposure',previouslyExposedBases());
  expect([...next.development,...next.holdout].some(c=>exposed.includes(c.baseId))).toBe(false);
 }finally{setRoot(prior);}
});
it('rejects malformed nested exposure reports instead of silently reopening their cases',()=>{
 const prior=root();setRoot(dir);
 try{
  const nested=path.join(dir,'.court/evaluations/diagnostics/experiment');fs.mkdirSync(nested,{recursive:true});
  const file=path.join(nested,'report.json');
  for(const value of [null,42,'']){
   fs.writeFileSync(file,JSON.stringify({rows:[{baseId:value}]}));
   expect(()=>previouslyExposedBases()).toThrow('Malformed diagnostic case identity');
  }
  fs.writeFileSync(file,'{');expect(()=>previouslyExposedBases()).toThrow();
 }finally{setRoot(prior);}
});
it('does not follow diagnostic custody symlinks',()=>{
 const prior=root();setRoot(dir);
 try{
  const nested=path.join(dir,'.court/evaluations/diagnostics/experiment');fs.mkdirSync(nested,{recursive:true});
  fs.symlinkSync(nested,path.join(nested,'loop'));
  expect(()=>previouslyExposedBases()).toThrow('symlink');
 }finally{setRoot(prior);}
});
it('retains a failed sentinel as terminal evidence rather than making it retryable',()=>{
 const {manifest,report,id}=fixture();report.rows[0].actual='wrong';
 expect(validateEvaluationResume(id,manifest,report,'frozen-runtime').failedSentinel).toBe(report.rows[0].baseId);
});

it('does not resume a superseded run or make provider calls',async()=>{
 const old=root();setRoot(dir);
 try{
  const id='f'.repeat(64),run=path.join(dir,'.court/evaluations',id);
  fs.mkdirSync(run,{recursive:true});fs.writeFileSync(path.join(run,'invalidated.json'),'{}');
  const {resumeEvaluation}=await import('../src/adjudication/evaluation.js');
  const {loadConfig}=await import('../src/llm/provider.js');
  fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture'}));
  let calls=0;
  await expect(resumeEvaluation(id,{model:'jev-1.13.0',async ask(){calls++;throw new Error('Unexpected call');}},
   {async complete(){calls++;return ''; }},loadConfig())).rejects.toThrow('Superseded evaluation');
  expect(calls).toBe(0);expect(fs.readFileSync(path.join(run,'invalidated.json'),'utf8')).toBe('{}');
 }finally{setRoot(old);}
});
