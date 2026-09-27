import fs from 'node:fs';
import crypto from 'node:crypto';
import {R} from '../paths.js';
import {withLock,assertLockHeld} from '../lock.js';
import {atomicJson,recoverFilings} from '../court/transaction.js';
import {loadConfig,type Config,type LLMProvider} from '../llm/provider.js';
import {hash,type Procedure} from './types.js';
import {isPinnedModel} from './jev.js';
import {baselineIdentity} from './baseline.js';
import {binding} from './engine.js';
import {CONTRACTS,validateProcedure} from './procedures.js';
import {sentinelCases} from './corpus.js';
import {createReferenceFrame,selectReferenceFrame} from './referenceFrame.js';
import {evaluationRuntimeDigest,previouslyExposedBases} from './evaluationRun.js';
import {SplitPlanSchema,AccuracyReportSchema,LatencyReportSchema,assessSplitEvidence,validateSplitPlan} from './splitEvaluation.js';
import {PILOT_COUNT,sizeLatencySample} from './pilotSizing.js';
import {QUALIFICATION_TARGET_PER_OUTCOME} from './qualification.js';
const read=(file:string)=>JSON.parse(fs.readFileSync(file,'utf8'));

/** Freeze evaluator-owned inputs. No holdout model calls or activation occur.
 * Start rechecks exposure under its lock, so a competing run cannot introduce
 * leakage between preparation and execution. */
export async function prepareSplitEvaluation(input:Procedure,provider:LLMProvider,cfg:Config,
 options:{pilot?:string;holdout?:number;waitMs?:number}={}){
 return withLock('prepare split evaluation',()=>prepareSplitEvaluationLocked(input,provider,cfg,options),{waitMs:options.waitMs});
}

/** Internal: caller owns the jurisdiction lock. */
export async function prepareSplitEvaluationLocked(input:Procedure,provider:LLMProvider,cfg:Config,
 options:{pilot?:string;holdout?:number}={}){
  assertLockHeld();recoverFilings();
  const p=validateProcedure(input),jev=cfg.jev;
  if(!jev||!isPinnedModel(jev.model)||cfg.provider==='mock'||hash(cfg)!==hash(loadConfig()))throw new Error('Live pinned evaluation configuration required');
  if(options.pilot&&!/^[a-f0-9]{64}$/.test(options.pilot))throw new Error('Invalid timing pilot ID');
  if(options.holdout!==undefined&&(!Number.isSafeInteger(options.holdout)||options.holdout<1||options.holdout>10000))throw new Error('Invalid holdout size');
  if(!options.pilot&&options.holdout!==undefined)throw new Error('Initial pilot has a fixed size of '+PILOT_COUNT+' cases');
  const runtime=evaluationRuntimeDigest();
  let count=PILOT_COUNT,latencyCount=PILOT_COUNT,pilotDigest=hash({method:'initial-pilot-v1',count:PILOT_COUNT}),rationale='Initial '+PILOT_COUNT+'-case paired timing pilot; no qualification claim';
  let sizing:ReturnType<typeof sizeLatencySample>|undefined;
  let priorBaseline:unknown;
  if(options.pilot){
   const directory=R('.court','evaluations','split',options.pilot);
   if(fs.existsSync(directory+'/invalidated.json'))throw new Error('Invalidated timing pilot');
   const manifest=read(directory+'/manifest.json');
   const plan=validateSplitPlan(manifest.plan,p,jev.policy,jev.model,runtime,manifest.frame);
   if(!plan.frameSelection)throw new Error('Timing pilot requires a verified reference frame');
   if(hash(plan)!==options.pilot||manifest.configHash!==hash(cfg))throw new Error('Timing pilot binding changed');
   const accuracy=AccuracyReportSchema.parse(read(directory+'/accuracy.json')),latency=LatencyReportSchema.parse(read(directory+'/latency.json'));
   const assessment=assessSplitEvidence(plan,accuracy,latency,p,jev.policy,jev.model,runtime,manifest.frame);
   const allowed=['Error bound unqualified for ','Fast-path P95 improvement below 20%','Total P95 regression against traditional first instance'];
   // Same rule as the workflow screen and the calibration: judge the rate the
   // holdout enforces, not the presence of a single error. One error in 244
   // accepted decisions is 0.41%, well inside the 1% bound, and refusing it here
   // stopped a pilot that had passed every screen.
   const observedRate=(o:{n:number;errors:number})=>o.n?o.errors/o.n:1;
   if(assessment.reasons.some(r=>!allowed.some(prefix=>r.startsWith(prefix)))||assessment.perOutcome.some(o=>observedRate(o)>.01))throw new Error('Pilot failed correctness, coverage or evidence checks; refine before qualification');
   sizing=sizeLatencySample(latency.rows);
   if(!sizing.adequate)throw new Error('Timing pilot too variable for the bounded sample schedule');
   const eligible=accuracy.rows.filter(r=>r.split==='holdout'&&!r.exactHit&&!r.mechanical);
   const minimumRate=Math.min(...CONTRACTS[p.family].outcomes.map(outcome=>eligible.filter(r=>r.actual===outcome).length/eligible.length));
   const estimated=Math.ceil(QUALIFICATION_TARGET_PER_OUTCOME/minimumRate); // planning cushion; measured bound remains decisive
   count=options.holdout??Math.max(estimated,sizing.count);
   if(!Number.isSafeInteger(count)||count>10000||count<sizing.count)throw new Error('Pilot does not support the requested bounded qualification size');
   latencyCount=sizing.count;pilotDigest=hash({plan,accuracy,latency,sizing});rationale=JSON.stringify({method:sizing.method,pilot:options.pilot,sizing});priorBaseline=plan.baseline;
  }
  let baseline;
  try{
   await provider.complete({promptName:'qualification-baseline-identity',caseId:'split-preparation',system:'Return only a readiness acknowledgment.',user:'Ready?'});
   baseline=baselineIdentity(provider,cfg.model,cfg.traditionalFallbackModel);
  }catch{throw Object.assign(new Error('Split preparation pending: traditional baseline identity unavailable'),{code:8});}
  if(priorBaseline&&hash(priorBaseline)!==hash(baseline))throw new Error('Timing pilot baseline drift');
  if(evaluationRuntimeDigest()!==runtime||hash(cfg)!==hash(loadConfig()))throw new Error('Evaluation inputs changed during preparation');
  const excludedBases=previouslyExposedBases(),random=()=>crypto.randomBytes(32).toString('hex');
  const frame=createReferenceFrame(p.family,Math.min(10000,count+Math.max(64,Math.ceil(count*.1))),random(),excludedBases);
  const selected=selectReferenceFrame(frame,count,random(),excludedBases),cases=[...sentinelCases(p.family),...selected.cases];
  const plan=SplitPlanSchema.parse({version:1,kind:'split-evaluation-plan',binding:binding(p,jev.policy,jev.model),procedureHash:hash(p),model:jev.model,runtime,
   population:frame.population,baseline,frozenAt:new Date().toISOString(),excludedBases,
   ...(options.pilot?{pilotEvidence:{id:options.pilot,evidenceHash:pilotDigest}}:{}),
   frameSelection:{method:selected.method,frameHash:selected.frameHash,frameSize:selected.frameSize,availableSize:selected.availableSize,count,seed:selected.selectionSeed},
   cases:cases.map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,split:c.split,exactHit:false,mechanical:false})),
   latency:{seed:random(),count:latencyCount,pilotDigest,rationale}});
  validateSplitPlan(plan,p,jev.policy,jev.model,runtime,frame);
  const id=hash(plan),directory=R('.court','evaluations','prepared',id),planFile=directory+'/plan.json',frameFile=directory+'/frame.json';
  atomicJson(frameFile,frame);atomicJson(planFile,plan);
  atomicJson(directory+'/preparation.json',{version:1,kind:options.pilot?'qualification-preparation':'timing-pilot-preparation',pilot:options.pilot??null,sizing:sizing??null,planHash:id});
  return {id,planFile,frameFile,holdoutCount:count,latencyCount,purpose:options.pilot?'qualification-evidence':'timing-pilot'};
}
