import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect} from 'vitest';
import {AccuracyReportSchema,LatencyReportSchema,SplitPlanSchema,latencySample,validateSplitPlan,assessSplitEvidence} from '../src/adjudication/splitEvaluation.js';
import {seed} from '../src/adjudication/procedures.js';
import {sentinelCases} from '../src/adjudication/corpus.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import {binding} from '../src/adjudication/engine.js';
import {ReportSchema} from '../src/adjudication/qualification.js';
fixtureJurisdiction();
const p=seed('scope'),model='jev-1.13.0',runtime=hash('runtime'),b=binding(p,DEFAULT_POLICY,model);
// Algebra fixtures, not evidence of independent real-world samples.
function fixture(){
 const cases=Array.from({length:700},(_,i)=>({baseId:'base-'+i,packetHash:hash(i),expected:i<300?'within_scope':i<600?'outside_scope':'refer',split:'holdout' as const,exactHit:false,mechanical:false}));
 const sentinels=sentinelCases('scope').map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:'sentinel' as const,exactHit:false,mechanical:false}));
 const baseline={provider:'cli' as const,requestedModel:'fixture-model',observedModels:['fixture-model']};
 const plan=SplitPlanSchema.parse({version:1,kind:'split-evaluation-plan',binding:b,procedureHash:hash(p),model,runtime,population:'test-only',baseline,
  frozenAt:'2026-09-22T00:00:00.000Z',excludedBases:['development'],cases:[...sentinels,...cases],
  latency:{seed:'frozen-seed',count:40,pilotDigest:hash('pilot-fixture'),rationale:'Schema test only; not a real pilot sample design'}});
 const metadata={version:1,planHash:hash(plan),startedAt:'2026-09-22T00:01:00.000Z',completedAt:'2026-09-22T01:00:00.000Z'};
 const accuracy=AccuracyReportSchema.parse({...metadata,kind:'accuracy-evidence',rows:plan.cases.map(c=>({...c,actual:c.expected,binding:b}))});
 const latency=LatencyReportSchema.parse({...metadata,kind:'latency-evidence',rows:latencySample(plan).map(c=>({...c,actual:c.expected,binding:b,baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100}))});
 return {plan,accuracy,latency};
}
function assess(f:ReturnType<typeof fixture>){return assessSplitEvidence(f.plan,f.accuracy,f.latency,p,DEFAULT_POLICY,model,runtime);}
it('measures accuracy without dummy timings and latency on a separate frozen subset',()=>{
 const f=fixture(),r=assess(f);
 expect(r.passesMeasuredGates).toBe(true);expect(r.perOutcome.map(r=>r.n)).toEqual([300,300]);
 expect(r.coverage).toBe(600/700);expect(f.latency.rows.length).toBe(40);
 expect(f.accuracy.rows[0]).not.toHaveProperty('traditionalTotalMs');
 expect(AccuracyReportSchema.safeParse({...f.accuracy,rows:[{...f.accuracy.rows[0],traditionalTotalMs:0}]}).success).toBe(false);
 expect(ReportSchema.safeParse(f.accuracy).success).toBe(false);expect(ReportSchema.safeParse(f.latency).success).toBe(false);
});
it('selects latency identities independently of accuracy results and input order',()=>{
 const f=fixture(),before=latencySample(f.plan);
 f.accuracy.rows.forEach(r=>r.actual='refer');f.plan.cases.reverse();
 expect(latencySample(f.plan)).toEqual(before);
});
it.each(['incomplete','duplicate','wrong label','wrong packet','wrong binding','unfrozen','plan mismatch','missing sentinel','insufficient accepted','low coverage','unknown outcome'])(
 'rejects accuracy evidence: %s',change=>{
 const f=fixture();
 if(change==='incomplete')f.accuracy.rows.pop();
 if(change==='duplicate')f.accuracy.rows[10]=f.accuracy.rows[11];
 if(change==='wrong label')f.accuracy.rows[10].expected='outside_scope';
 if(change==='wrong packet')f.accuracy.rows[10].packetHash=hash('changed');
 if(change==='wrong binding')f.accuracy.rows[10].binding=hash('changed');
 if(change==='unfrozen')f.accuracy.startedAt='2026-09-21T00:00:00.000Z';
 if(change==='plan mismatch')f.accuracy.planHash=hash('changed');
 if(change==='missing sentinel')f.accuracy.rows[0].actual='refer';
 if(change==='insufficient accepted')f.accuracy.rows.filter(r=>r.actual==='within_scope').slice(0,2).forEach(r=>r.actual='refer');
 if(change==='low coverage')f.accuracy.rows.filter(r=>r.split==='holdout').forEach(r=>r.actual='refer');
 if(change==='unknown outcome')f.accuracy.rows[10].actual='invented';
 expect(assess(f).passesMeasuredGates).toBe(false);
});
it.each(['omitted filing','different baseline','different case','missing case','slow referrals','different Jev decision'])(
 'rejects latency evidence: %s',change=>{
 const f=fixture();
 if(change==='omitted filing')f.latency.rows[0].verifiedFiling=false;
 if(change==='different baseline')f.latency.rows[0].baseline.requestedModel='other';
 if(change==='different case')f.latency.rows[0].baseId='unselected';
 if(change==='missing case')f.latency.rows.pop();
 if(change==='slow referrals')f.latency.rows.filter(r=>r.actual==='refer').forEach(r=>r.jevTotalMs=1000);
 if(change==='different Jev decision')f.latency.rows[0].actual='needs_evidence';
 if(change==='different baseline')expect(()=>assess(f)).toThrow();else expect(assess(f).passesMeasuredGates).toBe(false);
});
it.each(['leakage','duplicate base','duplicate packet','changed sentinel','missing sentinel','model drift','runtime drift','oversized latency'])(
 'rejects an invalid freeze: %s',change=>{
 const {plan}=fixture();
 if(change==='leakage')plan.excludedBases.push(plan.cases[6].baseId);
 if(change==='duplicate base')plan.cases[7].baseId=plan.cases[6].baseId;
 if(change==='duplicate packet')plan.cases[7].packetHash=plan.cases[6].packetHash;
 if(change==='changed sentinel')plan.cases[0].expected='invented';
 if(change==='missing sentinel')plan.cases.shift();
 if(change==='model drift')plan.model='jev-1.14.0';
 if(change==='runtime drift')plan.runtime=hash('other');
 if(change==='oversized latency')plan.latency.count=701;
 expect(()=>validateSplitPlan(plan,p,DEFAULT_POLICY,model,runtime)).toThrow();
});
it('retains the 299 independent zero-error threshold separately for each binding outcome',()=>{
 const f=fixture(),benchmarked=new Set(f.latency.rows.map(r=>r.baseId));
 const positive=f.accuracy.rows.filter(r=>r.actual==='within_scope'&&!benchmarked.has(r.baseId));
 positive[0].actual='refer';expect(assess(f).passesMeasuredGates).toBe(true);
 expect(assess(f).perOutcome[0].n).toBe(299);
 positive[1].actual='refer';expect(assess(f).reasons).toContain('Error bound unqualified for within_scope');
});
it('does not count exact hits and mechanically resolved cases toward accuracy or coverage',()=>{
 const f=fixture(),row=f.plan.cases.find(c=>c.baseId==='base-0')!;row.mechanical=true;
 f.accuracy.rows.find(r=>r.baseId===row.baseId)!.mechanical=true;
 f.accuracy.planHash=hash(f.plan);f.latency.planHash=hash(f.plan);
 f.latency.rows=latencySample(f.plan).map(c=>({...c,actual:c.expected,binding:b,baseline:f.plan.baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100}));
 const r=assess(f);expect(r.perOutcome[0].n).toBe(299);expect(r.coverage).toBe(599/699);
});
