import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setRoot,root} from '../src/paths.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import {seed,INTAKE} from '../src/adjudication/procedures.js';
import {binding} from '../src/adjudication/engine.js';
import {sentinelCases} from '../src/adjudication/corpus.js';
import {qualificationCorpus} from '../src/adjudication/qualificationCorpus.js';
import {SplitPlanSchema,latencySample} from '../src/adjudication/splitEvaluation.js';
import {loadConfig} from '../src/llm/provider.js';
import {evaluateDecision,benchmarkCase} from '../src/adjudication/evaluation.js';
import {evaluationRuntimeDigest,previouslyExposedBases} from '../src/adjudication/evaluationRun.js';
import {collectSplitEvaluation,resumeSplitEvaluation,startSplitEvaluation} from '../src/adjudication/splitRunner.js';
vi.mock('../src/adjudication/evaluation.js',()=>({evaluateDecision:vi.fn(),benchmarkCase:vi.fn()}));
vi.mock('../src/adjudication/evaluationRun.js',async original=>({...await original<typeof import('../src/adjudication/evaluationRun.js')>(),evaluationRuntimeDigest:vi.fn(()=> '1'.repeat(64))}));
let dir:string,old:string;
beforeEach(()=>{
 old=root();dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-split-runner-'));setRoot(dir);vi.clearAllMocks();
 vi.mocked(evaluationRuntimeDigest).mockReturnValue('1'.repeat(64));
 vi.mocked(evaluateDecision).mockImplementation(async(test,_p,c)=>{
  await c.ask({record:test.packet},{intake:INTAKE},AbortSignal.timeout(1000));
  return {actual:test.expected,model:c.model,reason:'scripted fixture',intake:{question:INTAKE,state:{record:test.packet,authority:{}},answer:{type:'choice',choice:'scope',confidence:1,probabilities:{completion:0,scope:1,conditions:0,other:0}},model:c.model,ms:1}};
 });
 vi.mocked(benchmarkCase).mockImplementation(async(test,p,c,policy,_provider,_cfg,baseline)=>({
  baseId:test.baseId,packetHash:hash(test.packet),split:test.split,expected:test.expected,actual:test.expected,
  exactHit:false,mechanical:false,binding:binding(p,policy,c.model),baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100,
 }));
});
afterEach(()=>{setRoot(old);fs.rmSync(dir,{recursive:true,force:true});});
function fixture(){
 const p=seed('scope'),model='jev-1.13.0';
 fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture-model',jev:{model,mode:'shadow',policy:DEFAULT_POLICY}}));
 const cases=[...sentinelCases('scope'),...qualificationCorpus('scope',1,6,'split-runner-fixture').holdout];
 const baseline={provider:'cli' as const,requestedModel:'fixture-model',observedModels:['fixture-model']};
 const plan=SplitPlanSchema.parse({version:1,kind:'split-evaluation-plan',binding:binding(p,DEFAULT_POLICY,model),procedureHash:hash(p),model,
  runtime:'1'.repeat(64),population:'test-only',baseline,frozenAt:'2026-09-22T00:00:00.000Z',excludedBases:[],
  cases:cases.map(t=>({baseId:t.baseId,packetHash:hash(t.packet),expected:t.expected,split:t.split,exactHit:false,mechanical:false})),
  latency:{seed:'fixture-seed',count:2,pilotDigest:hash('fixture-pilot'),rationale:'Unit fixture only'}});
 const cfg=loadConfig();
 const client={model,ask:vi.fn(async()=>{
  expect(fs.existsSync(path.join(dir,'.court-lock/owner.json'))).toBe(true);
  expect(previouslyExposedBases()).toEqual(cases.map(c=>c.baseId).sort());
  return {model,answers:{},inputTokens:1,ms:1};
 })};
 const provider={complete:vi.fn(async()=>{throw new Error('Unexpected traditional call outside benchmark');})};
 const run=()=>collectSplitEvaluation(plan,cases,p,client,DEFAULT_POLICY,provider,cfg);
 return {p,plan,cases,client,provider,cfg,run,directory:path.join(dir,'.court/evaluations/split',hash(plan))};
}
it('benchmarks only the selected subset and reuses each benchmark decision for accuracy',async()=>{
 const f=fixture(),result=await f.run();
 expect(benchmarkCase).toHaveBeenCalledTimes(2);expect(evaluateDecision).toHaveBeenCalledTimes(f.cases.length-2);
 expect(f.provider.complete).not.toHaveBeenCalled();
 expect(result.assessment.passesMeasuredGates).toBe(false); // intentionally insufficient fixture sample
 const accuracy=JSON.parse(fs.readFileSync(path.join(f.directory,'accuracy.json'),'utf8'));
 const latency=JSON.parse(fs.readFileSync(path.join(f.directory,'latency.json'),'utf8'));
 expect(accuracy.rows).toHaveLength(f.cases.length);expect(latency.rows).toHaveLength(2);
 const untimed=f.cases.find(c=>!latencySample(f.plan).some(t=>t.baseId===c.baseId))!;
 const checkpoint=JSON.parse(fs.readFileSync(path.join(f.directory,'cases',hash(untimed.baseId),'checkpoint.json'),'utf8'));
 expect(checkpoint.results['jev-decision'].intake).toMatchObject({state:{record:untimed.packet},answer:{choice:'scope'}});
 expect(fs.existsSync(path.join(dir,'.court-lock'))).toBe(false);
 await f.run();expect(benchmarkCase).toHaveBeenCalledTimes(2);expect(evaluateDecision).toHaveBeenCalledTimes(f.cases.length-2);
 expect(JSON.parse(fs.readFileSync(path.join(f.directory,'accuracy.json'),'utf8'))).toEqual(accuracy);
 expect(JSON.parse(fs.readFileSync(path.join(f.directory,'latency.json'),'utf8'))).toEqual(latency);
 expect(fs.statSync(path.join(f.directory,'manifest.json')).mode&0o777).toBe(0o600);
 expect(fs.existsSync(path.join(dir,'.court/procedures'))?fs.readdirSync(path.join(dir,'.court/procedures')).filter(f=>f.startsWith('scope-active')):[]).toEqual([]);
});
it('recovers accuracy interruption without repeating Jev and redacts pending errors',async()=>{
 const f=fixture(),selected=new Set(latencySample(f.plan).map(c=>c.baseId));
 const failed=f.cases.find(c=>c.split==='holdout'&&!selected.has(c.baseId))!;
 const evaluate=vi.mocked(evaluateDecision).getMockImplementation()!;
 vi.mocked(evaluateDecision).mockImplementation(async(...args)=>{
  if(args[0].baseId===failed.baseId)throw new Error('PRIVATE-EXCEPTION');
  return evaluate(...args);
 });
 await expect(f.run()).rejects.toMatchObject({code:8});
 const before=vi.mocked(evaluateDecision).mock.calls.filter(c=>c[0].baseId===failed.baseId).length;
 await f.run();expect(vi.mocked(evaluateDecision).mock.calls.filter(c=>c[0].baseId===failed.baseId)).toHaveLength(before);
 const accuracy=JSON.parse(fs.readFileSync(path.join(f.directory,'accuracy.json'),'utf8'));
 expect(accuracy.rows.find((r:any)=>r.baseId===failed.baseId).actual).toBe('refer');
 expect(fs.readFileSync(path.join(f.directory,'progress.json'),'utf8')).not.toContain('PRIVATE-EXCEPTION');
});
it('retries incomplete benchmark filing through the existing checkpoint directory',async()=>{
 const f=fixture(),bench=vi.mocked(benchmarkCase).getMockImplementation()!;
 vi.mocked(benchmarkCase).mockRejectedValueOnce(new Error('kernel failure')).mockImplementation(bench);
 await expect(f.run()).rejects.toMatchObject({code:8});
 const first=vi.mocked(benchmarkCase).mock.calls[0];
 await f.run();const second=vi.mocked(benchmarkCase).mock.calls[1];
 expect(second[0].baseId).toBe(first[0].baseId);expect(second[7]).toBe(first[7]);
});
it('invalidates failed sentinels and suspends the matching active procedure',async()=>{
 const f=fixture(),active=path.join(dir,'.court/procedures/scope-active.json');fs.mkdirSync(path.dirname(active),{recursive:true});
 fs.writeFileSync(active,JSON.stringify({binding:f.plan.binding,suspended:false}));
 vi.mocked(evaluateDecision).mockResolvedValueOnce({actual:'refer',model:f.client.model,reason:'scripted wrong sentinel'});
 const r=await f.run();expect(r.assessment.passesMeasuredGates).toBe(false);expect(benchmarkCase).not.toHaveBeenCalled();
 expect(JSON.parse(fs.readFileSync(active,'utf8')).suspended).toBe(true);
 await expect(f.run()).rejects.toThrow('Superseded');
});
it.each(['packet','runtime','model','configuration','manifest','saved row'])( 'rejects drift: %s',async change=>{
 const f=fixture();await f.run();const calls=vi.mocked(evaluateDecision).mock.calls.length;
 if(change==='packet')f.cases[0].packet.question+=' changed';
 if(change==='runtime')vi.mocked(evaluationRuntimeDigest).mockReturnValue('2'.repeat(64));
 if(change==='model')f.client.model='jev-1.14.0';
 if(change==='configuration')f.cfg.model='changed';
 if(change==='manifest'){
  const file=path.join(f.directory,'manifest.json'),m=JSON.parse(fs.readFileSync(file,'utf8'));m.configHash=hash('changed');fs.writeFileSync(file,JSON.stringify(m));
 }
 if(change==='saved row'){
  const file=path.join(f.directory,'cases',hash(latencySample(f.plan)[0].baseId),'row.json');
  const r=JSON.parse(fs.readFileSync(file,'utf8'));r.verifiedFiling=false;fs.writeFileSync(file,JSON.stringify(r));
 }
 await expect(f.run()).rejects.toThrow();expect(evaluateDecision).toHaveBeenCalledTimes(calls);
});

it('resumes an existing manifest by ID without new provider calls or replacement sampling',async()=>{
 const f=fixture(),result=await f.run(),calls=f.client.ask.mock.calls.length;
 const resumed=await resumeSplitEvaluation(result.id,f.client,f.provider,f.cfg);
 expect(resumed.id).toBe(result.id);expect(f.client.ask).toHaveBeenCalledTimes(calls);
 await expect(resumeSplitEvaluation('../escape',f.client,f.provider,f.cfg)).rejects.toThrow('Invalid split evaluation ID');
 const file=path.join(f.directory,'manifest.json'),m=JSON.parse(fs.readFileSync(file,'utf8'));
 m.plan.latency.seed='replacement';fs.writeFileSync(file,JSON.stringify(m));
 await expect(resumeSplitEvaluation(result.id,f.client,f.provider,f.cfg)).rejects.toThrow('manifest ID');
 expect(f.client.ask).toHaveBeenCalledTimes(calls);
});
it('snapshots a validated reference frame and resumes after the original frame file is removed',async()=>{
 const f=fixture();
 const {createReferenceFrame,selectReferenceFrame}=await import('../src/adjudication/referenceFrame.js');
 const frame=createReferenceFrame('scope',30,hash('runner-frame'),[],'2026-09-21T00:00:00.000Z');
 const selected=selectReferenceFrame(frame,6,hash('runner-selection'));
 f.cases.splice(0,f.cases.length,...sentinelCases('scope'),...selected.cases);
 f.plan.population=frame.population;
 f.plan.frameSelection={method:selected.method,frameHash:selected.frameHash,frameSize:selected.frameSize,availableSize:selected.availableSize,count:6,seed:selected.selectionSeed};
 f.plan.cases=f.cases.map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split as 'holdout'|'sentinel',exactHit:false,mechanical:false})) as typeof f.plan.cases;
 const file=path.join(dir,'.court/evaluations/frames',hash(frame)+'.json');fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(frame));
 const result=await f.run();fs.rmSync(file);
 const calls=f.client.ask.mock.calls.length;
 await resumeSplitEvaluation(result.id,f.client,f.provider,f.cfg);
 expect(f.client.ask).toHaveBeenCalledTimes(calls);
 const manifestFile=path.join(result.directory,'manifest.json'),m=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
 expect(m.frame).toEqual(frame);delete m.frame;fs.writeFileSync(manifestFile,JSON.stringify(m));
 await expect(resumeSplitEvaluation(result.id,f.client,f.provider,f.cfg)).rejects.toThrow('Frozen reference frame missing');
});

async function startFixture(){
 const f=fixture();
 const {createReferenceFrame,selectReferenceFrame}=await import('../src/adjudication/referenceFrame.js');
 const frame=createReferenceFrame('scope',30,hash('start-frame'),[],'2026-09-21T00:00:00.000Z');
 const selected=selectReferenceFrame(frame,6,hash('start-selection'));
 f.cases.splice(0,f.cases.length,...sentinelCases('scope'),...selected.cases);
 f.plan.population=frame.population;
 f.plan.frameSelection={method:selected.method,frameHash:selected.frameHash,frameSize:selected.frameSize,availableSize:selected.availableSize,count:6,seed:selected.selectionSeed};
 f.plan.cases=f.cases.map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split as 'holdout'|'sentinel',exactHit:false,mechanical:false}));
 return {...f,frame,start:()=>startSplitEvaluation(f.plan,frame,f.p,f.client,f.provider,f.cfg)};
}
it('starts a frame-backed plan under one lock and requires resume for existing runs',async()=>{
 const f=await startFixture(),result=await f.start(),calls=f.client.ask.mock.calls.length;
 expect(result.id).toBe(hash(f.plan));expect(benchmarkCase).toHaveBeenCalledTimes(2);
 await expect(f.start()).rejects.toThrow('already exists');
 await resumeSplitEvaluation(result.id,f.client,f.provider,f.cfg);
 expect(f.client.ask).toHaveBeenCalledTimes(calls);
});
it('rejects omitted exposure history before a new run reserves cases or calls models',async()=>{
 const f=await startFixture();
 const file=path.join(dir,'.court/evaluations/diagnostics/prior.json');
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify({rows:[{baseId:'previous-development-case'}]}));
 await expect(f.start()).rejects.toThrow('prior exposure');
 expect(f.client.ask).not.toHaveBeenCalled();expect(benchmarkCase).not.toHaveBeenCalled();
 expect(fs.existsSync(path.join(dir,'.court/evaluations/split',hash(f.plan),'manifest.json'))).toBe(false);
});
it('does not accept unbound plans or caller-edited reference labels at launch',async()=>{
 const f=await startFixture();
 f.plan.cases[6].expected='refer';
 await expect(f.start()).rejects.toThrow('reference labels');
 delete f.plan.frameSelection;
 await expect(f.start()).rejects.toThrow('require a reference frame');
 expect(f.client.ask).not.toHaveBeenCalled();expect(benchmarkCase).not.toHaveBeenCalled();
});

it('collects serving verification checkpoints and invokes automatic activation only for pilot-backed runs',async()=>{
 // Component test: statistical rejection cases are covered separately by the
 // real split-qualification suite. Here isolate collection/recovery/activation.
 const evidenceModule=await import('../src/adjudication/splitEvaluation.js');
 const qualificationModule=await import('../src/adjudication/splitQualification.js');
 const measured={passesMeasuredGates:true,reasons:[],coverage:1,perOutcome:[],jevP95:20,traditionalP95:100};
 const evidenceSpy=vi.spyOn(evidenceModule,'assessSplitEvidence').mockReturnValue(measured);
 const qualificationSpy=vi.spyOn(qualificationModule,'assessSplitQualification').mockImplementation((input:any)=>
  ({...measured,qualified:input.verification.length===2,scope:input.scope}));
 try{
  const f=await startFixture(),pilotPlan=structuredClone(f.plan),pilotId=hash(pilotPlan);
  const pilotDir=path.join(dir,'.court/evaluations/split',pilotId);fs.mkdirSync(pilotDir,{recursive:true});
  const metadata={version:1,planHash:pilotId,startedAt:pilotPlan.frozenAt,completedAt:pilotPlan.frozenAt};
  fs.writeFileSync(pilotDir+'/manifest.json',JSON.stringify({plan:pilotPlan,frame:f.frame}));
  fs.writeFileSync(pilotDir+'/accuracy.json',JSON.stringify({...metadata,kind:'accuracy-evidence',rows:pilotPlan.cases.map(c=>({...c,actual:c.expected,binding:pilotPlan.binding}))}));
  fs.writeFileSync(pilotDir+'/latency.json',JSON.stringify({...metadata,kind:'latency-evidence',rows:latencySample(pilotPlan).map(c=>({...c,actual:c.expected,binding:pilotPlan.binding,baseline:pilotPlan.baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100}))}));
  f.plan.pilotEvidence={id:pilotId,evidenceHash:hash('scripted-pilot')};
  const result=await collectSplitEvaluation(f.plan,f.cases,f.p,f.client,DEFAULT_POLICY,f.provider,f.cfg,{frame:f.frame});
  expect(result.qualification?.qualified).toBe(true);
  const active=JSON.parse(fs.readFileSync(path.join(dir,'.court/procedures/scope-active-jev-1.13.0.json'),'utf8'));
  const report=JSON.parse(fs.readFileSync(path.join(dir,'.court/procedures/reports',active.report+'.json'),'utf8'));
  expect(report.verification).toHaveLength(2);expect(report.verification.every((v:any)=>v.ms>=0)).toBe(true);
  const before=qualificationSpy.mock.calls.length;
  await resumeSplitEvaluation(result.id,f.client,f.provider,f.cfg);
  expect(qualificationSpy.mock.calls.length-before).toBe(1); // activation recheck, no timing resampling
  expect(benchmarkCase).toHaveBeenCalledTimes(2);
 }finally{evidenceSpy.mockRestore();qualificationSpy.mockRestore();}
});
