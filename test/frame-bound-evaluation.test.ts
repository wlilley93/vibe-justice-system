import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect} from 'vitest';
import {createReferenceFrame,selectReferenceFrame} from '../src/adjudication/referenceFrame.js';
import {finiteErrorUpperBound} from '../src/adjudication/finiteSampling.js';
import {SplitPlanSchema,validateSplitPlan,assessSplitEvidence,latencySample,AccuracyReportSchema,LatencyReportSchema} from '../src/adjudication/splitEvaluation.js';
import {hash,DEFAULT_POLICY} from '../src/adjudication/types.js';
import {seed} from '../src/adjudication/procedures.js';
import {sentinelCases} from '../src/adjudication/corpus.js';
import {binding} from '../src/adjudication/engine.js';
fixtureJurisdiction();
function fixture(){
 const p=seed('scope'),model='jev-1.13.0',runtime=hash('runtime');
 const frame=createReferenceFrame('scope',1400,hash('frame-bound'),[],'2026-09-22T00:00:00.000Z');
 const development=selectReferenceFrame(frame,50,hash('development'));
 const selection=selectReferenceFrame(frame,1000,hash('holdout'),development.cases.map(c=>c.baseId));
 const baseline={provider:'cli' as const,requestedModel:'fixture',observedModels:['fixture']};
 const plan=SplitPlanSchema.parse({version:1,kind:'split-evaluation-plan',binding:binding(p,DEFAULT_POLICY,model),procedureHash:hash(p),model,runtime,population:frame.population,baseline,
  frozenAt:'2026-09-22T00:01:00.000Z',excludedBases:selection.excludedBases,
  frameSelection:{method:selection.method,frameHash:selection.frameHash,frameSize:selection.frameSize,availableSize:selection.availableSize,count:1000,seed:selection.selectionSeed},
  cases:[...sentinelCases('scope'),...selection.cases].map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split,exactHit:false,mechanical:false})),
  latency:{seed:'timing',count:40,pilotDigest:hash('fixture'),rationale:'test only'}});
 const metadata={version:1,planHash:hash(plan),startedAt:'2026-09-22T00:02:00.000Z',completedAt:'2026-09-22T00:03:00.000Z'};
 const accuracy=AccuracyReportSchema.parse({...metadata,kind:'accuracy-evidence',rows:plan.cases.map(c=>({...c,actual:c.expected,binding:plan.binding}))});
 const latency=LatencyReportSchema.parse({...metadata,kind:'latency-evidence',rows:latencySample(plan).map(c=>({...c,actual:c.expected,binding:plan.binding,baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100}))});
 return {p,model,runtime,frame,plan,accuracy,latency};
}
it('reconstructs exact oracle-labelled cases and uses the finite-population bound',()=>{
 const f=fixture();expect(validateSplitPlan(f.plan,f.p,DEFAULT_POLICY,f.model,f.runtime,f.frame)).toEqual(f.plan);
 const result=assessSplitEvidence(f.plan,f.accuracy,f.latency,f.p,DEFAULT_POLICY,f.model,f.runtime,f.frame);
 expect(result.passesMeasuredGates).toBe(true);
 for(const r of result.perOutcome)expect(r.upper).toBe(finiteErrorUpperBound(r.errors,r.n));
 expect(()=>assessSplitEvidence(f.plan,f.accuracy,f.latency,f.p,DEFAULT_POLICY,f.model,f.runtime)).toThrow();
});
it.each(['seed','label','packet','exclusion','size','frame hash','population','time','order','mechanical'])(
 'rejects altered frame evidence: %s',change=>{
 const f=fixture();
 if(change==='seed')f.plan.frameSelection!.seed=hash('another seed');
 if(change==='label')f.plan.cases[10].expected=f.plan.cases[10].expected==='within_scope'?'outside_scope':'within_scope';
 if(change==='packet')f.plan.cases[10].packetHash=hash('another packet');
 if(change==='exclusion')f.plan.excludedBases.pop();
 if(change==='size')f.plan.frameSelection!.availableSize++;
 if(change==='frame hash')f.plan.frameSelection!.frameHash=hash('another frame');
 if(change==='population')f.plan.population='another population';
 if(change==='time')f.frame.createdAt='2026-09-22T00:04:00.000Z';
 if(change==='order')[f.plan.cases[10],f.plan.cases[11]]=[f.plan.cases[11],f.plan.cases[10]];
 if(change==='mechanical')f.plan.cases[10].mechanical=true;
 expect(()=>validateSplitPlan(f.plan,f.p,DEFAULT_POLICY,f.model,f.runtime,f.frame)).toThrow();
});
