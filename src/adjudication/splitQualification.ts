import {z} from 'zod';
import {hash, type Procedure,type Policy} from './types.js';
import {CONTRACTS} from './procedures.js';
import {SEMANTIC_POPULATION} from './semanticPopulation.js';
import {SplitPlanSchema,AccuracyReportSchema,LatencyReportSchema,assessSplitEvidence} from './splitEvaluation.js';
import {percentile95,FAST_PATH_IMPROVEMENT,TOTAL_REGRESSION_LIMIT} from './qualification.js';
import {sizeLatencySample} from './pilotSizing.js';

export const SplitSnapshotSchema=z.object({plan:SplitPlanSchema,frame:z.unknown(),accuracy:AccuracyReportSchema,latency:LatencyReportSchema}).strict();
export type SplitSnapshot=z.infer<typeof SplitSnapshotSchema>;
export const SplitQualificationSchema=z.object({version:z.literal(3),kind:z.literal('split-qualification'),scope:z.string(),
 evaluation:SplitSnapshotSchema,pilot:SplitSnapshotSchema,
 verification:z.array(z.object({baseId:z.string(),evidenceHash:z.string().regex(/^[a-f0-9]{64}$/),ms:z.number().finite().nonnegative()}).strict())}).strict();
export type SplitQualification=z.infer<typeof SplitQualificationSchema>;
/** Qualification concerns the declared rule-derived family profile. The runtime
 * still applies its mandatory applicability and evidence gates; this certificate
 * does not assert that arbitrary court traffic has the reference distribution. */
export const qualificationScope=(p:Procedure)=>hash({version:2,family:p.family,contract:CONTRACTS[p.family],population:SEMANTIC_POPULATION,
 speedStandard:'fast-path-and-total-regression',
 inference:'frozen-reference-frame',deployment:'existing-family-contract-with-mandatory-applicability-findings',model:'exact-pinned-provider-release'});

export const qualificationEvidenceHash=(report:SplitQualification)=>{const {verification,...evidence}=report;return hash(evidence);};

export function assessSplitQualification(input:unknown,p:Procedure,policy:Policy,model:string,runtime?:string){
 const report=SplitQualificationSchema.parse(input),main=report.evaluation,pilot=report.pilot;
 const measured=assessSplitEvidence(main.plan,main.accuracy,main.latency,p,policy,model,runtime??main.plan.runtime,main.frame);
 const preliminary=assessSplitEvidence(pilot.plan,pilot.accuracy,pilot.latency,p,policy,model,main.plan.runtime,pilot.frame);
 const reasons=[...measured.reasons];
 const outcomes:readonly string[]=CONTRACTS[p.family].outcomes;
 if(report.scope!==qualificationScope(p))reasons.push('Qualification family scope changed');
 if(!main.plan.frameSelection||!pilot.plan.frameSelection)reasons.push('Qualification requires verified reference frames');
 if(main.plan.population!==SEMANTIC_POPULATION||pilot.plan.population!==SEMANTIC_POPULATION)reasons.push('Unsupported qualification population');
 if(hash(main.plan.baseline)!==hash(pilot.plan.baseline))reasons.push('Pilot baseline differs from qualification');
 const pilotTolerated=['Error bound unqualified for ','Fast-path P95 improvement below 20%','Total P95 regression against traditional first instance'];
 if(preliminary.reasons.some(r=>!pilotTolerated.some(prefix=>r.startsWith(prefix)))||preliminary.perOutcome.some(o=>o.errors))
  reasons.push('Timing pilot failed correctness, coverage or integrity checks');
 if(Date.parse(main.plan.frozenAt)<Math.max(Date.parse(pilot.accuracy.completedAt),Date.parse(pilot.latency.completedAt)))reasons.push('Qualification was frozen before the pilot completed');
 const excluded=new Set(main.plan.excludedBases);
 if(pilot.plan.cases.some(c=>!excluded.has(c.baseId))||pilot.plan.excludedBases.some(id=>!excluded.has(id)))reasons.push('Qualification omitted pilot exposures');
 const sizing=sizeLatencySample(pilot.latency.rows);
 const pilotDigest=hash({plan:pilot.plan,accuracy:pilot.accuracy,latency:pilot.latency,sizing});
 if(!sizing.adequate||main.plan.latency.count!==sizing.count||main.plan.latency.pilotDigest!==pilotDigest||
  main.plan.pilotEvidence?.id!==hash(pilot.plan)||main.plan.pilotEvidence?.evidenceHash!==pilotDigest)
  reasons.push('Timing sample does not match frozen pilot sizing');
 const evidenceHash=qualificationEvidenceHash(report),seen=new Set<string>();
 if(report.verification.length!==main.latency.rows.length)reasons.push('Missing serving verification timings');
 for(const timing of report.verification){
  if(timing.evidenceHash!==evidenceHash||seen.has(timing.baseId)||!main.latency.rows.some(r=>r.baseId===timing.baseId))reasons.push('Serving verification timing binding mismatch');
  seen.add(timing.baseId);
 }
 const verified=(row:{baseId:string;jevTotalMs:number})=>row.jevTotalMs+(report.verification.find(v=>v.baseId===row.baseId)?.ms??Infinity);
 const jevP95=percentile95(main.latency.rows.map(verified));
 const fastVerifiedP95=percentile95(main.latency.rows.filter(row=>outcomes.includes(row.actual)).map(verified));
 if(!Number.isFinite(fastVerifiedP95)||fastVerifiedP95>measured.fastTraditionalP95*FAST_PATH_IMPROVEMENT)
  reasons.push('Fast-path P95 including serving verification improvement below 20%');
 if(!Number.isFinite(jevP95)||jevP95>measured.traditionalP95*TOTAL_REGRESSION_LIMIT)
  reasons.push('Total P95 including serving verification exceeds traditional first instance');
 return {...measured,jevP95,fastVerifiedP95,qualified:reasons.length===0,reasons:[...new Set(reasons)],scope:report.scope};
}
