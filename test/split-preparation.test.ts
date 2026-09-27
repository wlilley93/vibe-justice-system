import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {root,setRoot} from '../src/paths.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import {seed} from '../src/adjudication/procedures.js';
import {loadConfig} from '../src/llm/provider.js';
import {prepareSplitEvaluation} from '../src/adjudication/splitPreparation.js';
import {sizeLatencySample,PILOT_COUNT} from '../src/adjudication/pilotSizing.js';
import {latencySample,validateSplitPlan} from '../src/adjudication/splitEvaluation.js';
import {evaluationRuntimeDigest} from '../src/adjudication/evaluationRun.js';
let dir:string,old:string;
beforeEach(()=>{old=root();dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-prepare-'));setRoot(dir);});
afterEach(()=>{setRoot(old);fs.rmSync(dir,{recursive:true,force:true});});
const read=(p:string)=>JSON.parse(fs.readFileSync(p,'utf8'));
function fixture(){
 fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture',jev:{model:'jev-1.13.0',mode:'shadow',policy:DEFAULT_POLICY}}));
 const cfg=loadConfig(),p=seed('scope');
 const provider={identity:{provider:'cli' as const,requestedModel:'fixture',observedModels:['fixture']},complete:vi.fn(async()=>{
  expect(fs.existsSync(path.join(dir,'.court-lock/owner.json'))).toBe(true);return 'ready';
 })};
 return {cfg,p,provider};
}
async function pilot(){
 const f=fixture(),prepared=await prepareSplitEvaluation(f.p,f.provider,f.cfg),plan=read(prepared.planFile),frame=read(prepared.frameFile);
 const directory=path.join(dir,'.court/evaluations/split',prepared.id);fs.mkdirSync(directory,{recursive:true});
 const metadata={version:1,planHash:prepared.id,startedAt:new Date().toISOString(),completedAt:new Date().toISOString()};
 const accuracy={...metadata,kind:'accuracy-evidence',rows:plan.cases.map((c:any)=>({...c,actual:c.expected,binding:plan.binding}))};
 const latency={...metadata,kind:'latency-evidence',rows:latencySample(plan).map(c=>({...c,actual:c.expected,binding:plan.binding,baseline:plan.baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100}))};
 fs.writeFileSync(directory+'/manifest.json',JSON.stringify({plan,frame,configHash:hash(f.cfg)}));
 fs.writeFileSync(directory+'/accuracy.json',JSON.stringify(accuracy));fs.writeFileSync(directory+'/latency.json',JSON.stringify(latency));
 return {...f,prepared,plan,frame,directory,accuracy,latency};
}
it('freezes an evaluator-generated initial pilot without running Jev or writing a ruling',async()=>{
 const f=fixture(),a=await prepareSplitEvaluation(f.p,f.provider,f.cfg),plan=read(a.planFile),frame=read(a.frameFile);
 expect(a.holdoutCount).toBe(PILOT_COUNT);expect(a.latencyCount).toBe(PILOT_COUNT);expect(a.purpose).toBe('timing-pilot');
 expect(validateSplitPlan(plan,f.p,DEFAULT_POLICY,'jev-1.13.0',evaluationRuntimeDigest(),frame)).toEqual(plan);
 expect(f.provider.complete).toHaveBeenCalledTimes(1);
 expect(fs.existsSync(path.join(dir,'.court/evaluations/split'))).toBe(false);
 expect(fs.existsSync(path.join(dir,'.justice'))).toBe(false);
 expect(fs.statSync(a.planFile).mode&0o777).toBe(0o600);
});
it('sizes fresh qualification evidence from the pilot and excludes every pilot base',async()=>{
 const f=await pilot(),a=await prepareSplitEvaluation(f.p,f.provider,f.cfg,{pilot:f.prepared.id}),plan=read(a.planFile);
 expect(a.purpose).toBe('qualification-evidence');expect(a.holdoutCount).toBeGreaterThan(600);expect(a.latencyCount).toBe(64);
 expect(f.plan.cases.every((c:any)=>plan.excludedBases.includes(c.baseId))).toBe(true);
 const oldBases=new Set(f.plan.cases.map((c:any)=>c.baseId));
 expect(plan.cases.filter((c:any)=>c.split==='holdout').some((c:any)=>oldBases.has(c.baseId))).toBe(false);
});
it.each(['missing filing','wrong label','sentinel failure','binding error','incomplete','runtime','unbound','invalidated'])(
 'rejects unusable pilot before another provider call: %s',async change=>{
 const f=await pilot();
 if(change==='missing filing')f.latency.rows[0].verifiedFiling=false;
 if(change==='wrong label')f.latency.rows[0].expected='invented';
 if(change==='sentinel failure')f.accuracy.rows[0].actual='within_scope';
 if(change==='binding error'){
  // A rate above the 1% the holdout enforces, not a single error: one error in a
  // few hundred accepted decisions is inside the bound by construction.
  for(const row of f.accuracy.rows.filter((r:any)=>r.split==='holdout')){
   row.actual=row.expected==='within_scope'?'outside_scope':'within_scope';
   const latency=f.latency.rows.find((r:any)=>r.baseId===row.baseId);if(latency)latency.actual=row.actual;
  }
 }
 if(change==='incomplete')f.latency.rows.pop();
 if(change==='runtime')f.plan.runtime=hash('drift');
 if(change==='unbound')delete f.plan.frameSelection;
 if(change==='invalidated')fs.writeFileSync(f.directory+'/invalidated.json','{}');
 fs.writeFileSync(f.directory+'/accuracy.json',JSON.stringify(f.accuracy));fs.writeFileSync(f.directory+'/latency.json',JSON.stringify(f.latency));
 fs.writeFileSync(f.directory+'/manifest.json',JSON.stringify({plan:f.plan,frame:f.frame,configHash:hash(f.cfg)}));
 await expect(prepareSplitEvaluation(f.p,f.provider,f.cfg,{pilot:f.prepared.id})).rejects.toThrow();
 expect(f.provider.complete).toHaveBeenCalledTimes(1);
});
it('redacts baseline failure as pending and leaves no prepared plan',async()=>{
 const f=fixture();f.provider.complete.mockRejectedValueOnce(new Error('PRIVATE PROVIDER DATA'));
 await expect(prepareSplitEvaluation(f.p,f.provider,f.cfg)).rejects.toMatchObject({code:8,message:'Split preparation pending: traditional baseline identity unavailable'});
 expect(fs.existsSync(path.join(dir,'.court/evaluations/prepared'))).toBe(false);
});
it('bounds pilot sizing, is reproducible, and does not treat absent tails as a statistical guarantee',()=>{
 const stable=Array.from({length:PILOT_COUNT},()=>({jevTotalMs:20,traditionalTotalMs:100}));
 expect(sizeLatencySample(stable)).toEqual(sizeLatencySample(stable));expect(sizeLatencySample(stable).count).toBe(64);
 expect(()=>sizeLatencySample(stable.slice(1))).toThrow();
 const variable=stable.map((r,i)=>({...r,jevTotalMs:i<Math.ceil(PILOT_COUNT*0.1)?5000+i*120:20}));
 expect(sizeLatencySample(variable).count).toBeGreaterThan(64);
 expect(()=>sizeLatencySample([{jevTotalMs:NaN,traditionalTotalMs:100},...stable])).toThrow();
});
