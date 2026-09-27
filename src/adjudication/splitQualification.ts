import {z} from 'zod';
import fs from 'node:fs';
import {R} from '../paths.js';
import {atomicJson} from '../court/transaction.js';
import {hash, type Procedure,type Policy} from './types.js';
import {CONTRACTS} from './procedures.js';
import {SEMANTIC_POPULATION} from './semanticPopulation.js';
import {SplitPlanSchema,AccuracyReportSchema,LatencyReportSchema,assessSplitEvidence} from './splitEvaluation.js';
import {percentile95,median,FAST_PATH_IMPROVEMENT,TYPICAL_IMPROVEMENT,SPEED_REASONS} from './qualification.js';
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

/** Serving must answer "may this procedure decide?" on every adjudication, and
 * recomputing the certificate costs about twenty-four seconds: parsing a ten
 * megabyte report, regenerating the reference frame, re-validating fifteen
 * hundred rows and running the sizing bootstrap. Every input that decision
 * depends on is already content-addressed - the report by its own hash, the
 * procedure by the active pointer, the policy and model by the binding - so the
 * verdict is a pure function of those hashes and can be recorded once at
 * activation and looked up thereafter. A changed input changes the key and the
 * lookup refuses. */
const ServingVerdictSchema=z.object({version:z.literal(1),kind:z.literal('serving-verdict'),key:z.string().regex(/^[a-f0-9]{64}$/),
 qualified:z.boolean(),reasons:z.array(z.string())}).strict();
export type ServingVerdictInput={report:string;procedure:string;binding:string;model:string;baseline:string};
/** Only the five content-addressed inputs. A verdict's own fields must never
 * enter the key, or writing it would change the key its lookup computes. */
export const servingVerdictKey=(input:ServingVerdictInput)=>hash({version:1,report:input.report,procedure:input.procedure,
 binding:input.binding,model:input.model,baseline:input.baseline});
export const servingVerdictFile=(report:string)=>R('.court','procedures','reports',report+'.serving.json');
export function writeServingVerdict(input:ServingVerdictInput&{qualified:boolean;reasons:string[]}):void{
 atomicJson(servingVerdictFile(input.report),{version:1,kind:'serving-verdict',key:servingVerdictKey(input),qualified:input.qualified,reasons:input.reasons});
}
export function servingQualified(input:ServingVerdictInput):boolean{
 const file=servingVerdictFile(input.report);
 if(!fs.existsSync(file))return false;
 try{const verdict=ServingVerdictSchema.parse(JSON.parse(fs.readFileSync(file,'utf8')));
  return verdict.key===servingVerdictKey(input)&&verdict.qualified;}
 catch{return false;}
}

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
 const pilotTolerated=['Error bound unqualified for ',...SPEED_REASONS];
 // The pilot's own error rate is judged against the rate the standard sets, not
 // against zero: the holdout tolerates a 1% bound and a pilot of a few hundred
 // decisions cannot distinguish a clean procedure from a very good one.
 const pilotRate=(o:{n:number;errors:number})=>o.n?o.errors/o.n:1;
 if(preliminary.reasons.some(r=>!pilotTolerated.some(prefix=>r.startsWith(prefix)))||preliminary.perOutcome.some(o=>pilotRate(o)>.01))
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
 // The deployed mixture is judged at its median, where the statistic resolves the
 // question the standard asks; the P95 ratio is published beside it.
 const verifiedMedian=median(main.latency.rows.map(verified));
 if(!Number.isFinite(verifiedMedian)||verifiedMedian>TYPICAL_IMPROVEMENT*measured.benchMedian)
  reasons.push('Typical packet including serving verification not 20% faster than the bench');
 return {...measured,jevP95,fastVerifiedP95,qualified:reasons.length===0,reasons:[...new Set(reasons)],scope:report.scope};
}
