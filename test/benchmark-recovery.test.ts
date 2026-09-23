import {it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {root,setRoot} from '../src/paths.js';
import {benchmarkCase} from '../src/adjudication/evaluation.js';
import {worldCase} from '../src/adjudication/qualificationCorpus.js';
import {seed} from '../src/adjudication/procedures.js';
import {DEFAULT_POLICY} from '../src/adjudication/types.js';
import {loadConfig} from '../src/llm/provider.js';
import type {DecisionClient} from '../src/adjudication/jev.js';
import {firstInstance} from '../src/court/bench.js';
import {fileRuling} from '../src/court/store.js';
vi.mock('../src/kernel/bridge.js',()=>({kernelAllocator:async()=>({})}));
vi.mock('../src/court/store.js',async importOriginal=>({...await importOriginal<typeof import('../src/court/store.js')>(),fileRuling:vi.fn()}));
vi.mock('../src/court/bench.js',()=>({firstInstance:vi.fn(async(provider:any)=>JSON.parse(await provider.complete({promptName:'fixture',caseId:'fixture',system:'fixture',user:'fixture'})))}));

it('resumes a failed filing with the original Jev decision and traditional opinion',async()=>{
 const original=root(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-benchmark-recovery-'));
 try{
  for(const d of ['.justice','law','lean/Vjs'])fs.mkdirSync(path.join(dir,d),{recursive:true});
  fs.writeFileSync(path.join(dir,'law/genesis.md'),'fixture jurisdiction');
  fs.writeFileSync(path.join(dir,'.justice/book.json'),'[]');
  fs.writeFileSync(path.join(dir,'.justice/SPEC-LAW.md'),'Apply supplied express conditions.');
  fs.writeFileSync(path.join(dir,'lean/Vjs/Book.lean'),'-- fixture only; filing is mocked in this recovery test');
  fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture-1',citationCourtCode:'TST',maxJsonRepairs:0}));
  setRoot(dir);
  const test=worldCase({family:'scope',disputed:false,terms:[{metric:0,operator:'atMost',limit:10,observed:2}]},'holdout','recovery');
  const p=seed('scope'),cfg=loadConfig();
  const baseline={provider:'cli' as const,requestedModel:'fixture-1',observedModels:['fixture-1']};
  const complete=vi.fn(async()=>{await new Promise(r=>setTimeout(r,5));return JSON.stringify({ruling:'Fixture',reasoning:'Fixture reasons',lawApplied:['SPEC-LAW']});});
  const provider={identity:baseline,complete};
  const ask=vi.fn<DecisionClient['ask']>(async(_state,questions)=>({model:'jev-1.13.0',inputTokens:1,ms:1,
   answers:Object.fromEntries(Object.entries(questions).map(([id,q])=>{
    if(q.type!=='choice')throw new Error('Unexpected fixture question');
    const choice=id==='intake'?'scope':'yes';return [id,{type:'choice',choice,confidence:1,probabilities:Object.fromEntries(Object.keys(q.criteria).map(k=>[k,k===choice?1:0]))}];
   }))}));
  const client={model:'jev-1.13.0',ask};let fail=true;
  vi.mocked(fileRuling).mockImplementation(async(_allocator,_court,_key,_matter,input)=>{
   if(input.execution?.method==='jev'&&fail){fail=false;throw new Error('Fixture Lean failure');}
   return {citation:'[2026] TST 1'} as any;
  });
  const checkpoint=path.join(dir,'.court/evaluations/fixture');
  await expect(benchmarkCase(test,p,client,DEFAULT_POLICY,provider,cfg,baseline,checkpoint)).rejects.toThrow('Fixture Lean failure');
  const calls=ask.mock.calls.length;expect(calls).toBeGreaterThan(0);
  const result=await benchmarkCase(test,p,client,DEFAULT_POLICY,provider,cfg,baseline,checkpoint);
  expect(result.actual).toBe('within_scope');expect(result.verifiedFiling).toBe(true);
  expect(ask).toHaveBeenCalledTimes(calls);expect(complete).toHaveBeenCalledTimes(1);
  expect(fs.existsSync(path.join(checkpoint,'checkpoint.json'))).toBe(true);
  const originalDecision=JSON.parse(fs.readFileSync(path.join(checkpoint,'checkpoint.json'),'utf8')).results['jev-decision'];
  expect(originalDecision.intake).toMatchObject({model:'jev-1.13.0',state:{record:test.packet},answer:{choice:'scope'}});
  expect(fs.readdirSync(path.join(checkpoint,'attempts')).length).toBeGreaterThan(0);
  for(const name of fs.readdirSync(path.join(checkpoint,'attempts')))
   expect(fs.statSync(path.join(checkpoint,'attempts',name)).mode&0o077).toBe(0);
  const saved=JSON.parse(fs.readFileSync(path.join(checkpoint,'checkpoint.json'),'utf8'));
  const interrupted=path.join(dir,'.court/evaluations/interrupted');fs.mkdirSync(interrupted,{recursive:true});
  fs.writeFileSync(path.join(interrupted,'checkpoint.json'),JSON.stringify({version:1,pin:saved.pin,results:{},charges:[],failures:[],
   active:{step:'jev-decision',leg:'jev',startedAt:Date.now()-10}}));
  ask.mockClear();complete.mockClear();
  const recovered=await benchmarkCase(test,p,client,DEFAULT_POLICY,provider,cfg,baseline,interrupted);
  expect(recovered.actual).toBe('refer');expect(ask).not.toHaveBeenCalled();expect(complete).toHaveBeenCalledTimes(2);
  const contexts=vi.mocked(firstInstance).mock.calls.map(call=>JSON.parse(call[4]));
  const referred=contexts.find(context=>context.jev?.referral==='Interrupted decision; no repeated Jev sampling');
  expect(referred).toMatchObject({authority:{spec:'Apply supplied express conditions.'},jev:{referral:'Interrupted decision; no repeated Jev sampling'}});
  expect(contexts.every(context=>context.jev&& !Object.hasOwn(context,'trace'))).toBe(true);

 }finally{setRoot(original);fs.rmSync(dir,{recursive:true,force:true});vi.restoreAllMocks();}
});
