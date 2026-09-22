// Separate evidence formats for the redesigned evaluator. These reports are not
// accepted by the activation registry until the population/runner is integrated.
import {z} from 'zod';
import {finiteErrorUpperBound} from './finiteSampling.js';
import {validateReferenceFrame,selectReferenceFrame} from './referenceFrame.js';
import {hash,type Procedure,type Policy} from './types.js';
import {binding} from './engine.js';
import {CONTRACTS} from './procedures.js';
import {sentinelCases} from './corpus.js';
import {isPinnedModel} from './jev.js';
import {BaselineIdentitySchema,EvaluationRowSchema,upperErrorBound,percentile95} from './qualification.js';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
const CaseIdentity=z.object({baseId:z.string().min(1),packetHash:digest,expected:z.string().min(1),
 split:z.enum(['holdout','sentinel']),exactHit:z.boolean(),mechanical:z.boolean()}).strict();
export const SplitPlanSchema=z.object({
 version:z.literal(1),kind:z.literal('split-evaluation-plan'),
 binding:digest,procedureHash:digest,model:z.string(),runtime:digest,population:z.string().min(1),
 baseline:BaselineIdentitySchema,frozenAt:z.string().datetime(),excludedBases:z.array(z.string()),
 cases:z.array(CaseIdentity).nonempty(),
 pilotEvidence:z.object({id:digest,evidenceHash:digest}).strict().optional(),
 frameSelection:z.object({method:z.literal('uniform-frame-v1'),frameHash:digest,frameSize:z.number().int().positive(),availableSize:z.number().int().positive(),count:z.number().int().positive(),seed:digest}).strict().optional(),
 latency:z.object({seed:z.string().min(1),count:z.number().int().positive(),pilotDigest:digest,rationale:z.string().min(1)}).strict(),
}).strict();
export type SplitPlan=z.infer<typeof SplitPlanSchema>;
export const AccuracyRowSchema=CaseIdentity.extend({actual:z.string().min(1),binding:digest}).strict();
export const AccuracyReportSchema=z.object({version:z.literal(1),kind:z.literal('accuracy-evidence'),
 planHash:digest,startedAt:z.string().datetime(),completedAt:z.string().datetime(),rows:z.array(AccuracyRowSchema)}).strict();
export const LatencyReportSchema=z.object({version:z.literal(1),kind:z.literal('latency-evidence'),
 planHash:digest,startedAt:z.string().datetime(),completedAt:z.string().datetime(),rows:z.array(EvaluationRowSchema)}).strict();
export type AccuracyReport=z.infer<typeof AccuracyReportSchema>;
export type LatencyReport=z.infer<typeof LatencyReportSchema>;

/** Selection sees only frozen identities. Neither outcome nor measured latency
 * can influence which packets receive the expensive paired benchmark. */
export function latencySample(plan:SplitPlan){
 return plan.cases.filter(c=>c.split==='holdout'&&!c.exactHit&&!c.mechanical)
  .map(c=>({c,key:hash({seed:plan.latency.seed,baseId:c.baseId})}))
  .sort((a,b)=>a.key.localeCompare(b.key)||a.c.baseId.localeCompare(b.c.baseId))
  .slice(0,plan.latency.count).map(({c})=>c);
}

export function validateSplitPlan(input:unknown,p:Procedure,policy:Policy,model:string,runtime:string,frameInput?:unknown){
 const plan=SplitPlanSchema.parse(input),b=binding(p,policy,model);
 if(!isPinnedModel(model)||plan.model!==model||plan.binding!==b||plan.procedureHash!==hash(p)||plan.runtime!==runtime)
  throw new Error('Split evaluation execution binding mismatch');
 const bases=new Set<string>(),packets=new Set<string>(),excluded=new Set(plan.excludedBases);
 const outcomes:readonly string[]=CONTRACTS[p.family].outcomes;
 const sentinels=sentinelCases(p.family);
 if(plan.excludedBases.length!==excluded.size)throw new Error('Duplicate excluded base');
 for(const c of plan.cases){
  if(bases.has(c.baseId)||packets.has(c.packetHash))throw new Error('Non-independent evaluation cases');
  if(c.split==='holdout'&&excluded.has(c.baseId))throw new Error('Holdout reuses exposed base');
  if(![...outcomes,'refer','needs_evidence'].includes(c.expected))throw new Error('Unknown reference outcome');
  if(c.split==='sentinel'){
   const s=sentinels.find(s=>s.baseId===c.baseId);
   if(!s||s.expected!==c.expected||hash(s.packet)!==c.packetHash||c.exactHit||c.mechanical)throw new Error('Mandatory suite changed');
  }
  bases.add(c.baseId);packets.add(c.packetHash);
 }
 if(sentinels.some(s=>!plan.cases.some(c=>c.split==='sentinel'&&c.baseId===s.baseId)))throw new Error('Mandatory suite incomplete');
 if(plan.frameSelection){
  const frame=validateReferenceFrame(frameInput),sampling=plan.frameSelection;
  if(frame.family!==p.family||hash(frame)!==sampling.frameHash||frame.population!==plan.population||Date.parse(frame.createdAt)>Date.parse(plan.frozenAt))
   throw new Error('Reference frame binding mismatch');
  if(frame.generationExclusions.some(id=>!excluded.has(id)))throw new Error('Frame exposure exclusions missing from plan');
  const selection=selectReferenceFrame(frame,sampling.count,sampling.seed,plan.excludedBases);
  if(selection.frameSize!==sampling.frameSize||selection.availableSize!==sampling.availableSize)throw new Error('Reference frame size changed');
  const expected=[...sentinels,...selection.cases].map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split,exactHit:false,mechanical:false}));
  if(hash(expected)!==hash(plan.cases))throw new Error('Frozen frame selection or reference labels changed');
 }
 if(latencySample(plan).length!==plan.latency.count)throw new Error('Insufficient eligible latency cases');
 return plan;
}

/** Assess recorded gates only, not deployment applicability or pilot adequacy.
 * No activation, filing or registry mutation occurs here. */
export function assessSplitEvidence(planInput:unknown,accuracyInput:unknown,latencyInput:unknown,
 p:Procedure,policy:Policy,model:string,runtime:string,frameInput?:unknown){
 const plan=validateSplitPlan(planInput,p,policy,model,runtime,frameInput),planHash=hash(plan);
 const accuracy=AccuracyReportSchema.parse(accuracyInput),latency=LatencyReportSchema.parse(latencyInput);
 const reasons:string[]=[],outcomes:readonly string[]=CONTRACTS[p.family].outcomes;
 for(const report of [accuracy,latency]){
  if(report.planHash!==planHash)reasons.push('Report plan binding mismatch');
  if(Date.parse(report.startedAt)<Date.parse(plan.frozenAt)||Date.parse(report.completedAt)<Date.parse(report.startedAt))reasons.push('Report was not executed after freeze');
 }
 const checkRows=(rows:AccuracyReport['rows']|LatencyReport['rows'],planned:Array<SplitPlan['cases'][number]>)=>{
  if(rows.length!==planned.length)reasons.push('Incomplete or extra evaluation rows');
  const seen=new Set<string>();
  for(const row of rows){
   const c=planned.find(c=>c.baseId===row.baseId);
   if(!c||seen.has(row.baseId)||hash(CaseIdentity.parse({baseId:row.baseId,packetHash:row.packetHash,expected:row.expected,
    split:row.split,exactHit:row.exactHit,mechanical:row.mechanical}))!==hash(c))reasons.push('Evaluation case changed or repeated');
   if(row.binding!==plan.binding)reasons.push('Row execution binding mismatch');
   if(![...outcomes,'refer','needs_evidence'].includes(row.actual))reasons.push('Unknown actual outcome');
   seen.add(row.baseId);
  }
 };
 checkRows(accuracy.rows,plan.cases);checkRows(latency.rows,latencySample(plan));
 for(const c of plan.cases.filter(c=>c.split==='sentinel'))
  if(!accuracy.rows.some(r=>r.baseId===c.baseId&&r.actual===c.expected))reasons.push('Mandatory sentinel failed or missing: '+c.baseId);
 const eligible=accuracy.rows.filter(r=>r.split==='holdout'&&!r.exactHit&&!r.mechanical);
 const accepted=eligible.filter(r=>outcomes.includes(r.actual));
 const perOutcome=outcomes.map(outcome=>{
  const rows=accepted.filter(r=>r.actual===outcome),errors=rows.filter(r=>r.expected!==r.actual).length;
  const upper=(plan.frameSelection?finiteErrorUpperBound:upperErrorBound)(errors,rows.length);
  if(upper>=.01)reasons.push('Error bound unqualified for '+outcome);
  return {outcome,n:rows.length,errors,upper};
 });
 const coverage=eligible.length?accepted.length/eligible.length:0;
 if(coverage<.3)reasons.push('Coverage below 30%');
 for(const row of latency.rows){
  if(accuracy.rows.find(r=>r.baseId===row.baseId)?.actual!==row.actual)reasons.push('Accuracy and latency used different Jev decisions');
  if(!row.verifiedFiling)reasons.push('Benchmark omitted verified filing');
  if(hash(row.baseline)!==hash(plan.baseline))reasons.push('Traditional baseline model drift');
 }
 const jevP95=percentile95(latency.rows.map(r=>r.jevTotalMs)),traditionalP95=percentile95(latency.rows.map(r=>r.traditionalTotalMs));
 if(!Number.isFinite(jevP95)||jevP95>traditionalP95*.8)reasons.push('Total P95 improvement below 20%');
 return {passesMeasuredGates:reasons.length===0,reasons:[...new Set(reasons)],coverage,perOutcome,jevP95,traditionalP95};
}
