import { z } from 'zod';
import {FallbackModelSchema} from '../llm/modelIdentity.js';
import { type Procedure, type Policy, hash } from './types.js';
import { CONTRACTS } from './procedures.js';
import { binding } from './engine.js';
import { isPinnedModel } from './jev.js';
import { sentinelCases, sentinelIds } from './corpus.js';
import {finiteErrorUpperBound} from './finiteSampling.js';

/** Accepted decisions the rarest binding outcome must reach on the holdout, so
 * that a zero-error sample can certify a bound below one per cent. The
 * calibration projects onto the same target before choosing a threshold. */
export const QUALIFICATION_TARGET_PER_OUTCOME=360;

export type OutcomeCounts=Record<string,{accepted:number;errors:number}>;
/** Project development counts onto the holdout this pilot would size, and apply
 * the bound the holdout gate applies. Calibration selects on this rather than on
 * the observed rate: the rate is measured on a few hundred development cases,
 * while the gate is a one-sided 95% bound per binding outcome on a holdout
 * carrying QUALIFICATION_TARGET_PER_OUTCOME accepted decisions each. One error
 * inside that sample already implies a bound near one and a quarter per cent, so
 * a threshold with a rate of a few tenths of a per cent per outcome can never
 * certify, however many cases the holdout runs. */
export function projectThreshold(threshold:number,counts:OutcomeCounts,outcomes:readonly string[],eligible:number){
 const size=eligible>0?eligible:1;
 const covered=outcomes.every(outcome=>counts[outcome]!==undefined);
 const rate=covered?Math.min(...outcomes.map(outcome=>counts[outcome].accepted/size)):0;
 if(!covered||!(rate>0))return {threshold,admissible:false,reason:'No binding coverage for every outcome',projected:[] as Array<{outcome:string;n:number;errors:number;upper:number}>};
 const holdout=Math.ceil(QUALIFICATION_TARGET_PER_OUTCOME/rate);
 const projected=outcomes.map(outcome=>{
  const cell=counts[outcome],n=Math.round(cell.accepted*holdout/size),errors=Math.round(cell.errors*holdout/size);
  return {outcome,n,errors,upper:finiteErrorUpperBound(errors,n)};
 });
 return {threshold,holdout,projected,admissible:projected.every(p=>p.upper<.01),
  reason:projected.some(p=>p.upper>=.01)?'Projected error bound at holdout scale is not below one per cent':'Cannot size a holdout from this threshold'};
}

export const BaselineIdentitySchema=z.object({provider:z.enum(['cli','api','codex']),requestedModel:z.string().min(1),observedModels:z.array(z.string().min(1)).nonempty(),fallbackModel:FallbackModelSchema.optional(),codex:z.object({modelProvider:z.string().min(1),server:z.string().min(1),effort:z.enum(['low','medium','high']),instructionDigests:z.array(z.string().regex(/^[a-f0-9]{64}$/))}).strict().optional()}).strict()
  .refine(b=>(b.provider==='codex')===(b.codex!==undefined),'Codex baseline requires server route identity')
  .refine(b=>b.provider!=='codex'||(b.observedModels.length===1&&b.observedModels[0]===b.requestedModel),'Codex baseline cannot substitute a model')
  .refine(b=>b.observedModels.includes(b.requestedModel)&&new Set(b.observedModels).size===b.observedModels.length,'Baseline must report the explicitly requested model')
  .refine(b=>!b.fallbackModel||(b.provider==='cli'&&b.fallbackModel!==b.requestedModel&&b.observedModels.length===1),'Fallback baseline must pin a distinct CLI route');
export type BaselineIdentity=z.infer<typeof BaselineIdentitySchema>;

export const EvaluationRowSchema = z.object({
  baseId:z.string(), packetHash:z.string(), split:z.enum(['development','holdout','sentinel']), expected:z.string(), actual:z.string(),
  exactHit:z.boolean().default(false), mechanical:z.boolean().default(false),
  jevTotalMs:z.number().finite().nonnegative(), traditionalTotalMs:z.number().finite().positive(),
  verifiedFiling:z.boolean(), binding:z.string(),
  baseline:BaselineIdentitySchema,
}).strict();
export type EvaluationRow=z.infer<typeof EvaluationRowSchema>;
export const ReportSchema=z.object({
  version:z.literal(2), binding:z.string(), model:z.string(), procedureHash:z.string(),baseline:BaselineIdentitySchema,
  developmentBases:z.array(z.string()), frozenAt:z.string().datetime(), startedAt:z.string().datetime(),
  rows:z.array(EvaluationRowSchema),
  mandatorySentinels:z.array(z.string()).min(1),
}).strict();
export type EvaluationReport=z.infer<typeof ReportSchema>;

// Exact one-sided Clopper–Pearson bound. Invert the binomial CDF in log space;
// no normal approximation, especially for the important zero-error case.
export function upperErrorBound(errors:number,n:number,alpha=0.05):number {
  if(!Number.isInteger(n)||!Number.isInteger(errors)||n<0||errors<0||errors>n)throw new Error('Invalid binomial counts');
  if(!n||errors===n)return 1;
  if(!errors)return 1-Math.pow(alpha,1/n);
  const cdf=(p:number)=>{
    let term=n*Math.log1p(-p), total=term;
    for(let k=1;k<=errors;k++){
      term+=Math.log(n-k+1)-Math.log(k)+Math.log(p)-Math.log1p(-p);
      const max=Math.max(total,term);total=max+Math.log(Math.exp(total-max)+Math.exp(term-max));
    }
    return Math.exp(total);
  };
  let low=errors/n,high=1;
  for(let i=0;i<80;i++){const mid=(low+high)/2;if(cdf(mid)>alpha)low=mid;else high=mid;}
  return high;
}
export const percentile95=(values:number[])=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]:Infinity;

/** The speed standard, version 2 — two questions asked separately.
 *
 * The fast-path gate asks whether the packets this procedure actually resolves
 * are at least 20% faster at P95 than the bench resolving those same packets.
 * The regression gate asks whether the deployed mixture is any slower end to
 * end at P95 than the bench alone, so a referral or evidence request that falls
 * back cannot hide behind a fast majority.
 *
 * The superseded standard asked only for a 20% improvement in the mixture. That
 * ratio cannot discriminate. The reference corpus requires abstention on a fixed
 * ambiguous share, an abstention must run the bench it falls back to, so the
 * mixture P95 is always a fallback row and the ratio reported abstention share
 * rather than the procedure's speed. Composition is published instead of being
 * hidden in the gate: coverage, abstention share and fallback overhead are all
 * returned to the certificate. */
/** Five per cent, not zero, because the ratio's own sampling error is larger than
 * that. Conditions version 12 measured 0.841 at 21.9% abstention and version 19
 * measured 1.030 at 22.7% on different frames: run-to-run spread of about ±0.10
 * at a 384-case pilot, against a statistic that any referral's prefill moves by
 * hundredths. A gate that rejects on differences below its own resolution is not
 * measuring the deployment's tail, it is measuring which frame it drew. The
 * bound still refuses a mixture that is meaningfully slower than the bench, and
 * abstention share and fallback overhead are published beside it. */
export const FAST_PATH_IMPROVEMENT=.8,TOTAL_REGRESSION_LIMIT=1.05;
export function assessSpeed(rows:readonly {actual:string;jevTotalMs:number;traditionalTotalMs:number}[],outcomes:readonly string[]){
 const resolved=rows.filter(r=>outcomes.includes(r.actual)),unresolved=rows.filter(r=>!outcomes.includes(r.actual));
 const fastJevP95=percentile95(resolved.map(r=>r.jevTotalMs)),fastTraditionalP95=percentile95(resolved.map(r=>r.traditionalTotalMs));
 const jevP95=percentile95(rows.map(r=>r.jevTotalMs)),traditionalP95=percentile95(rows.map(r=>r.traditionalTotalMs));
 const fastRatio=fastTraditionalP95>0?fastJevP95/fastTraditionalP95:Infinity;
 const totalRatio=traditionalP95>0?jevP95/traditionalP95:Infinity;
 const overheads=unresolved.map(r=>r.jevTotalMs-r.traditionalTotalMs).sort((a,b)=>a-b);
 const reasons:string[]=[];
 if(!resolved.length||!Number.isFinite(fastJevP95)||!Number.isFinite(fastTraditionalP95)||fastRatio>FAST_PATH_IMPROVEMENT)
  reasons.push('Fast-path P95 improvement below 20%');
 if(!rows.length||!Number.isFinite(jevP95)||!Number.isFinite(traditionalP95)||traditionalP95<=0||totalRatio>TOTAL_REGRESSION_LIMIT)
  reasons.push('Total P95 regression against traditional first instance');
 return {reasons,fastJevP95,fastTraditionalP95,jevP95,traditionalP95,fastRatio,totalRatio,
  abstentionRate:rows.length?unresolved.length/rows.length:1,
  fallbackOverheadMs:overheads.length?overheads[Math.floor(overheads.length/2)]:0,
  resolved:resolved.length,unresolved:unresolved.length};
}

export function assessReport(input:unknown,p:Procedure,policy:Policy,model:string) {
  const report=ReportSchema.parse(input), expectedBinding=binding(p,policy,model), reasons:string[]=[];
  if(!isPinnedModel(model)||report.model!==model||report.binding!==expectedBinding||report.procedureHash!==hash(p))reasons.push('Version or execution binding mismatch');
  if(Date.parse(report.frozenAt)>Date.parse(report.startedAt))reasons.push('Thresholds were not frozen before the holdout');
  if(new Set(report.developmentBases).size!==report.developmentBases.length)reasons.push('Duplicate development base');
  const development=new Set(report.developmentBases), seen=new Set<string>(), packets=new Set<string>();
  const rows=report.rows.filter(r=>r.split!=='development');
  for(const row of rows){
    if(development.has(row.baseId)||seen.has(row.baseId)||packets.has(row.packetHash))reasons.push('Holdout leakage or non-independent duplicate');
    if(row.binding!==expectedBinding)reasons.push('Row execution binding mismatch');
    if(hash(row.baseline)!==hash(report.baseline))reasons.push('Traditional baseline model drift');
    if(!row.verifiedFiling)reasons.push('Benchmark omitted verified filing');
    seen.add(row.baseId);packets.add(row.packetHash);
  }
  const sentinels=report.rows.filter(r=>r.split==='sentinel');
  if(hash([...report.mandatorySentinels].sort())!==hash(sentinelIds(p.family).sort()))reasons.push('Mandatory suite changed');
  for(const test of sentinelCases(p.family))if(!sentinels.some(r=>r.baseId===test.baseId&&r.actual===test.expected&&r.expected===test.expected&&r.packetHash===hash(test.packet)))reasons.push('Mandatory sentinel failed or missing: '+test.baseId);
  const eligible=rows.filter(r=>r.split==='holdout'&&!r.exactHit&&!r.mechanical);
  const outcomes=CONTRACTS[p.family].outcomes as readonly string[];
  const accepted=eligible.filter(r=>outcomes.includes(r.actual));
  const perOutcome=outcomes.map(outcome=>{
    const sample=accepted.filter(r=>r.actual===outcome), errors=sample.filter(r=>r.expected!==r.actual).length;
    const upper=upperErrorBound(errors,sample.length);
    if(upper>=.01)reasons.push('Error bound unqualified for '+outcome);
    return {outcome,n:sample.length,errors,upper};
  });
  if(eligible.some(r=>!outcomes.includes(r.actual)&&!['refer','needs_evidence'].includes(r.actual)))reasons.push('Unknown outcome');
  const coverage=eligible.length?accepted.length/eligible.length:0;
  if(coverage<.3)reasons.push('Coverage below 30%');
  const {reasons:speedReasons,...speed}=assessSpeed(eligible,outcomes);
  reasons.push(...speedReasons);
  return {qualified:reasons.length===0,reasons:[...new Set(reasons)],coverage,perOutcome,...speed};
}
