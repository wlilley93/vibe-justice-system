import {hash,DEFAULT_POLICY,type Procedure,type Policy} from '../../src/adjudication/types.js';
import {createReferenceFrame,selectReferenceFrame} from '../../src/adjudication/referenceFrame.js';
import {sentinelCases} from '../../src/adjudication/corpus.js';
import {binding} from '../../src/adjudication/engine.js';
import {SplitPlanSchema,latencySample} from '../../src/adjudication/splitEvaluation.js';
import {qualificationScope,qualificationEvidenceHash,type SplitSnapshot,type SplitQualification} from '../../src/adjudication/splitQualification.js';
import {sizeLatencySample,PILOT_COUNT} from '../../src/adjudication/pilotSizing.js';
const frames=new Map<string,ReturnType<typeof createReferenceFrame>>();
export const fixtureRuntime=hash('qualification-test-runtime');
export function splitReportFor(p:Procedure,policy:Policy=DEFAULT_POLICY,model='jev-1.13.0',baselineModel='fixture-baseline-1'):SplitQualification{
 let frame=frames.get(p.family);
 if(!frame){frame=createReferenceFrame(p.family,1800,hash('certificate-'+p.family),[],'2026-01-01T00:00:00.000Z');frames.set(p.family,frame);}
 const baseline={provider:'cli' as const,requestedModel:baselineModel,observedModels:[baselineModel]};
 const make=(count:number,excluded:string[],date:string,pilot?:SplitSnapshot):SplitSnapshot=>{
  const selected=selectReferenceFrame(frame!,count,hash('selection-'+date),excluded);
  const cases=[...sentinelCases(p.family),...selected.cases];
  const sizing=pilot?sizeLatencySample(pilot.latency.rows):undefined;
  const pilotDigest=pilot?hash({plan:pilot.plan,accuracy:pilot.accuracy,latency:pilot.latency,sizing}):hash('initial');
  const plan=SplitPlanSchema.parse({version:1,kind:'split-evaluation-plan',binding:binding(p,policy,model),procedureHash:hash(p),model,runtime:fixtureRuntime,population:frame!.population,baseline,
   frozenAt:date,excludedBases:excluded,...(pilot?{pilotEvidence:{id:hash(pilot.plan),evidenceHash:pilotDigest}}:{}),
   frameSelection:{method:selected.method,frameHash:selected.frameHash,frameSize:selected.frameSize,availableSize:selected.availableSize,count,seed:selected.selectionSeed},
   cases:cases.map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split,exactHit:false,mechanical:false})),
   latency:{seed:hash(date),count:sizing?.count??count,pilotDigest,rationale:'Scripted qualification test only'}});
  const at=new Date(Date.parse(date)+1000).toISOString(),metadata={version:1 as const,planHash:hash(plan),startedAt:at,completedAt:at};
  return {plan,frame,accuracy:{...metadata,kind:'accuracy-evidence',rows:plan.cases.map(c=>({...c,actual:c.expected,binding:plan.binding}))},
   latency:{...metadata,kind:'latency-evidence',rows:latencySample(plan).map(c=>({...c,actual:c.expected,binding:plan.binding,baseline,verifiedFiling:true,jevTotalMs:20,traditionalTotalMs:100}))}};
 };
 const pilot=make(PILOT_COUNT,[],'2026-01-02T00:00:00.000Z');
 const evaluation=make(1100,pilot.plan.cases.map(c=>c.baseId),'2026-01-03T00:00:00.000Z',pilot);
 const report:SplitQualification={version:3,kind:'split-qualification',scope:qualificationScope(p),evaluation,pilot,verification:[]};
 report.verification=evaluation.latency.rows.map(r=>({baseId:r.baseId,evidenceHash:qualificationEvidenceHash(report),ms:1}));
 return report;
}
