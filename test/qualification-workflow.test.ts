import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {root,setRoot,R} from '../src/paths.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import {seed,INTAKE} from '../src/adjudication/procedures.js';
import {loadConfig} from '../src/llm/provider.js';
import {evaluateDecision} from '../src/adjudication/evaluation.js';
import {prepareSplitEvaluationLocked} from '../src/adjudication/splitPreparation.js';
import {collectSplitEvaluationLocked} from '../src/adjudication/splitRunner.js';
import {qualificationWorkflow} from '../src/adjudication/qualificationWorkflow.js';
import {previouslyExposedBases,evaluationRuntimeDigest} from '../src/adjudication/evaluationRun.js';
import {createReferenceFrame,selectReferenceFrame} from '../src/adjudication/referenceFrame.js';
import {binding} from '../src/adjudication/engine.js';
import {sentinelCases} from '../src/adjudication/corpus.js';
import {atomicJson} from '../src/court/transaction.js';
vi.mock('../src/adjudication/evaluation.js',()=>({evaluateDecision:vi.fn()}));
vi.mock('../src/adjudication/splitPreparation.js',()=>({prepareSplitEvaluationLocked:vi.fn()}));
vi.mock('../src/adjudication/splitRunner.js',()=>({collectSplitEvaluationLocked:vi.fn()}));
let old:string,dir:string;
beforeEach(()=>{
 old=root();dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-workflow-'));setRoot(dir);vi.clearAllMocks();
 fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture',jev:{model:'jev-1.13.0',mode:'shadow',policy:DEFAULT_POLICY}}));
 vi.mocked(evaluateDecision).mockImplementation(async(test,_p,client)=>{
  expect(fs.existsSync(R('.court-lock','owner.json'))).toBe(true);
  expect(previouslyExposedBases()).toContain(test.baseId);
  return {actual:test.expected,model:client.model,reason:'scripted development',intake:{question:INTAKE,state:{record:test.packet,authority:{}},answer:{type:'choice',choice:'scope',confidence:1,probabilities:{completion:0,scope:1,conditions:0,other:0}},model:client.model,ms:1}};
 });
 vi.mocked(prepareSplitEvaluationLocked).mockImplementation(async(p,_provider,cfg,options={})=>{
  expect(fs.existsSync(R('.court-lock','owner.json'))).toBe(true);
  const excludedBases=previouslyExposedBases(),frame=createReferenceFrame(p.family,12,hash('frame-'+!!options.pilot),excludedBases);
  const selected=selectReferenceFrame(frame,6,hash('selection'),excludedBases),cases=[...sentinelCases(p.family),...selected.cases];
  const plan={version:1,kind:'split-evaluation-plan',binding:binding(p,cfg.jev!.policy,cfg.jev!.model),procedureHash:hash(p),model:cfg.jev!.model,runtime:evaluationRuntimeDigest(),population:frame.population,
   baseline:{provider:'cli',requestedModel:'fixture',observedModels:['fixture']},frozenAt:new Date().toISOString(),excludedBases,
   ...(options.pilot?{pilotEvidence:{id:options.pilot,evidenceHash:hash('pilot')}}:{}),
   frameSelection:{method:selected.method,frameHash:selected.frameHash,frameSize:selected.frameSize,availableSize:selected.availableSize,count:6,seed:selected.selectionSeed},
   cases:cases.map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split,exactHit:false,mechanical:false})),latency:{seed:hash('timing'),count:2,pilotDigest:hash('pilot'),rationale:'control-flow fixture'}};
  const id=hash(plan),planFile=R('.court','evaluations','prepared',id,'plan.json'),frameFile=R('.court','evaluations','prepared',id,'frame.json');
  atomicJson(planFile,plan);atomicJson(frameFile,frame);return {id,planFile,frameFile,holdoutCount:6,latencyCount:2,purpose:'fixture'};
 });
vi.mocked(collectSplitEvaluationLocked).mockImplementation(async(plan)=>{
 expect(fs.existsSync(R('.court-lock','owner.json'))).toBe(true);
  return {id:hash(plan),directory:'fixture',assessment:pilotAssessment(),
   ...(plan.pilotEvidence?{qualification:{...pilotAssessment(),qualified:true,passesMeasuredGates:true,scope:'fixture'}}:{})};
});
});
afterEach(()=>{setRoot(old);fs.rmSync(dir,{recursive:true,force:true});});
/** A pilot that clears every screen: 20% fast-path P95 and no total regression. */
const pilotAssessment=(over:Record<string,unknown>={})=>({passesMeasuredGates:false,reasons:[],coverage:1,perOutcome:[],
 jevP95:20,traditionalP95:100,fastJevP95:20,fastTraditionalP95:100,fastRatio:.2,totalRatio:.2,
 abstentionRate:0,fallbackOverheadMs:0,resolved:2,unresolved:0,...over});
function fixture(){
 const p=seed('scope'),cfg=loadConfig(),client={model:'jev-1.13.0',ask:vi.fn()},provider={complete:vi.fn()};
 return {p,cfg,client,provider,run:(resume?:string)=>qualificationWorkflow(p,client,provider,cfg,{development:20,resume})};
}
it('calibrates, freezes both stages and completes under one jurisdiction lock',async()=>{
 const f=fixture(),r=await f.run();expect(r.status).toBe('completed');expect(r.assessment.qualified).toBe(true);
 expect(r.procedure.threshold).toBe(.98);expect(r.procedure.version).toBe(2);
 expect(prepareSplitEvaluationLocked).toHaveBeenCalledTimes(2);expect(collectSplitEvaluationLocked).toHaveBeenCalledTimes(2);
 expect(evaluateDecision).toHaveBeenCalledTimes(20);expect(fs.existsSync(R('.court-lock'))).toBe(false);
 const development=R('.court','evaluations','workflows',r.id,'development');
 const journal=JSON.parse(fs.readFileSync(path.join(development,fs.readdirSync(development)[0]),'utf8'));
 expect(journal.results['jev-decision'].intake).toMatchObject({model:'jev-1.13.0',answer:{choice:'scope'}});
 await f.run(r.id);expect(evaluateDecision).toHaveBeenCalledTimes(20);expect(collectSplitEvaluationLocked).toHaveBeenCalledTimes(2);
});
it('resumes an interrupted development decision without resampling or replacing the manifest',async()=>{
 const f=fixture();vi.mocked(evaluateDecision).mockRejectedValueOnce(new Error('PRIVATE DATA'));
 const failure=await f.run().catch(e=>e);expect(failure.code).toBe(8);expect(failure.message).not.toContain('PRIVATE DATA');
 const id=fs.readdirSync(R('.court','evaluations','workflows'))[0],manifest=fs.readFileSync(R('.court','evaluations','workflows',id,'manifest.json'),'utf8');
 const result=await f.run(id);expect(result.status).toBe('completed');expect(evaluateDecision).toHaveBeenCalledTimes(20);
 expect(fs.readFileSync(R('.court','evaluations','workflows',id,'manifest.json'),'utf8')).toBe(manifest);
});
it('retains a prepared pilot across provider failure and rejects configuration drift',async()=>{
 const f=fixture();vi.mocked(collectSplitEvaluationLocked).mockRejectedValueOnce(Object.assign(new Error('failure'),{code:8}));
 await expect(f.run()).rejects.toMatchObject({code:8});
 const id=fs.readdirSync(R('.court','evaluations','workflows'))[0],state=JSON.parse(fs.readFileSync(R('.court','evaluations','workflows',id,'state.json'),'utf8'));
 await f.run(id);expect(vi.mocked(collectSplitEvaluationLocked).mock.calls[1][0]).toEqual(vi.mocked(collectSplitEvaluationLocked).mock.calls[0][0]);
 expect(prepareSplitEvaluationLocked).toHaveBeenCalledTimes(2);expect(state.pilot).toBeTruthy();
 fs.writeFileSync(R('vjs.config.json'),JSON.stringify({...f.cfg,model:'changed'}));
 await expect(f.run(id)).rejects.toThrow('configuration');
});
it('rejects a failed pilot without preparing or running a holdout',async()=>{
 const f=fixture();vi.mocked(collectSplitEvaluationLocked).mockResolvedValueOnce({id:hash('pilot'),directory:'fixture',assessment:pilotAssessment({coverage:.1})});
 const r=await f.run();expect(r.status).toBe('rejected');expect(r.assessment.qualified).toBe(false);
 expect(prepareSplitEvaluationLocked).toHaveBeenCalledTimes(1);expect(collectSplitEvaluationLocked).toHaveBeenCalledTimes(1);
});
it('screens the pilot on the rate the standard sets, not on a single error',async()=>{
 const f=fixture();
 // 1 error in 149 accepted is 0.67%: under the 1% the holdout enforces, so the
 // pilot must let it through and let the holdout decide.
 vi.mocked(collectSplitEvaluationLocked).mockResolvedValueOnce({id:hash('pilot'),directory:'fixture',
  assessment:pilotAssessment({perOutcome:[{outcome:'satisfied',n:81,errors:0,upper:0.036},{outcome:'unsatisfied',n:149,errors:1,upper:0.038}]})});
 const r=await f.run();expect(r.status).toBe('completed');
});
it('refuses a pilot whose error rate exceeds the bound',async()=>{
 const f=fixture();
 vi.mocked(collectSplitEvaluationLocked).mockResolvedValueOnce({id:hash('pilot'),directory:'fixture',
  assessment:pilotAssessment({perOutcome:[{outcome:'satisfied',n:80,errors:4,upper:0.1},{outcome:'unsatisfied',n:120,errors:0,upper:0.03}]})});
 const r=await f.run();expect(r.status).toBe('rejected');
 expect(r.assessment.reasons).toContain('Pilot failed correctness, coverage or mandatory sentinels');
});
it('rejects an internal workflow call without owning the jurisdiction lock',async()=>{
 const f=fixture(),{qualificationWorkflowLocked}=await import('../src/adjudication/qualificationWorkflow.js');
 await expect(qualificationWorkflowLocked(f.p,f.client,f.provider,f.cfg,{development:20})).rejects.toThrow('must own');
 expect(evaluateDecision).not.toHaveBeenCalled();expect(fs.existsSync(R('.court','evaluations'))).toBe(false);
});

it.each([['Fast-path P95 improvement below 20%'],['Typical packet not 20% faster than the bench'],
 ['Referral overhead above a quarter of the bench time']])
('does not spend a holdout after an inadequate pilot speed screen (%s)',async(reason)=>{
 const f=fixture();vi.mocked(collectSplitEvaluationLocked).mockResolvedValueOnce({id:hash('pilot'),directory:'fixture',assessment:pilotAssessment({reasons:[reason]})});
 const r=await f.run();expect(r.status).toBe('rejected');expect(r.assessment.qualified).toBe(false);
 expect(r.assessment.reasons).toContain('Pilot fast-path or total P95 speed screen failed; refine before fresh qualification');
 expect(r.holdout).toBeUndefined();
 await f.run(r.id);
 expect(prepareSplitEvaluationLocked).toHaveBeenCalledTimes(1);expect(collectSplitEvaluationLocked).toHaveBeenCalledTimes(1);
});
it('proceeds when the pilot carries no speed reason',async()=>{
 const f=fixture();vi.mocked(collectSplitEvaluationLocked).mockResolvedValueOnce({id:hash('pilot'),directory:'fixture',assessment:pilotAssessment({fastRatio:.8,mixtureRatio:.8,totalRatio:1})});
 const r=await f.run();expect(r.status).toBe('completed');expect(collectSplitEvaluationLocked).toHaveBeenCalledTimes(2);
});
it('honours a pinned threshold and records the projection beside it',async()=>{
 const f=fixture(),r=await qualificationWorkflow(f.p,f.client,f.provider,f.cfg,{development:20,threshold:.95});
 expect(r.status).toBe('completed');expect(r.procedure.threshold).toBe(.95);
 const calibration=JSON.parse(fs.readFileSync(R('.court','evaluations','workflows',r.id,'calibration.json'),'utf8'));
 expect(calibration.pinned).toBe(true);expect(calibration.selected).toBe(.95);
 expect(calibration.projection.threshold).toBe(.95);
 // A pin buys nothing else: the pilot still screened and the holdout still decided.
 expect(collectSplitEvaluationLocked).toHaveBeenCalledTimes(2);
 expect(evaluateDecision).toHaveBeenCalledTimes(20);
});
it('refuses a pin that is not a calibration step',async()=>{
 const f=fixture();
 await expect(qualificationWorkflow(f.p,f.client,f.provider,f.cfg,{development:20,threshold:.83})).rejects.toThrow('Pinned threshold');
});
