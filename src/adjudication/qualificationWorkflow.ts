import {EvaluationDecisionSchema as Decision} from './decisionRecord.js';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {z} from 'zod';
import {R} from '../paths.js';
import {withLock,assertLockHeld} from '../lock.js';
import {atomicJson,recoverFilings} from '../court/transaction.js';
import {loadConfig,type Config,type LLMProvider} from '../llm/provider.js';
import {hash,ProcedureSchema,CasePacketSchema,type Procedure} from './types.js';
import {type DecisionClient,isPinnedModel} from './jev.js';
import {validateProcedure,CONTRACTS} from './procedures.js';
import {semanticCorpus} from './semanticPopulation.js';
import {evaluationRuntimeDigest,previouslyExposedBases} from './evaluationRun.js';
import {evaluateDecision} from './evaluation.js';
import {EvaluationJournal} from './evaluationJournal.js';
import {outcomeAtThreshold} from './development.js';
import {saveCandidate,listProcedures} from './registry.js';
import {prepareSplitEvaluationLocked} from './splitPreparation.js';
import {collectSplitEvaluationLocked} from './splitRunner.js';
import {SplitPlanSchema} from './splitEvaluation.js';
import {selectReferenceFrame,validateReferenceFrame} from './referenceFrame.js';
import {sentinelCases} from './corpus.js';
import {projectThreshold,SPEED_REASONS} from './qualification.js';
import {replayPilot,selectStepUp} from './pilotReplay.js';
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const Manifest=z.object({version:z.literal(1),kind:z.literal('split-qualification-workflow'),original:ProcedureSchema,runtime:digest,configHash:digest,model:z.string(),
 createdAt:z.string().datetime(),nonce:digest,holdout:z.number().int().positive().max(10000).optional(),
 development:z.array(z.object({baseId:z.string(),split:z.literal('development'),packet:CasePacketSchema,expected:z.string()}).strict()).min(1).max(1000)}).strict();
const State=z.object({procedure:ProcedureSchema.optional(),pilot:digest.optional(),holdout:digest.optional(),stepUps:z.number().int().nonnegative().optional(),status:z.enum(['running','pending','rejected','completed']),
 reason:z.string().optional(),qualified:z.boolean().optional()}).strict();
const CALIBRATION_THRESHOLDS=[.5,.6,.7,.8,.85,.9,.95,.98];

const read=(file:string)=>JSON.parse(fs.readFileSync(file,'utf8'));
export async function qualificationWorkflow(original:Procedure,client:DecisionClient,provider:LLMProvider,cfg:Config,options:{development?:number;holdout?:number;resume?:string;threshold?:number;waitMs?:number}={}){
 return withLock('qualification workflow',()=>qualificationWorkflowLocked(original,client,provider,cfg,options),{waitMs:options.waitMs});
}
/** Internal entry point for CLI/refinement that already owns the court lock. */
export async function qualificationWorkflowLocked(original:Procedure,client:DecisionClient,provider:LLMProvider,cfg:Config,
 options:{development?:number;holdout?:number;resume?:string;threshold?:number}={}){
  assertLockHeld();recoverFilings();const p=validateProcedure(original),jev=cfg.jev,runtime=evaluationRuntimeDigest();
 const outcomes:readonly string[]=CONTRACTS[p.family].outcomes;
 if(!jev||cfg.provider==='mock'||!isPinnedModel(client.model)||client.model!==jev.model||hash(cfg)!==hash(loadConfig()))throw new Error('Live pinned workflow configuration required');
 // Validated before the workflow's own failure handling: a bad pin is the
 // caller's error and must be reported as one, not filed as a pending run.
 const pinned=options.threshold;
 if(pinned!==undefined&&!(pinned>=p.threshold&&pinned<=1&&CALIBRATION_THRESHOLDS.includes(pinned)))
  throw new Error('Pinned threshold must be one of the calibration steps at or above the procedure threshold');
 let manifest:z.infer<typeof Manifest>,id:string;
 if(options.resume){
  id=digest.parse(options.resume);manifest=Manifest.parse(read(R('.court','evaluations','workflows',id,'manifest.json')));
  if(hash(manifest)!==id||manifest.runtime!==runtime||manifest.configHash!==hash(cfg)||manifest.model!==client.model||hash(manifest.original)!==hash(p))throw new Error('Qualification workflow binding changed');
 }else{
  const count=options.development??120;
  if(!Number.isSafeInteger(count)||count<1||count>1000)throw new Error('Development size must be 1 through 1000');
  if(options.holdout!==undefined&&(!Number.isSafeInteger(options.holdout)||options.holdout<1||options.holdout>10000))throw new Error('Invalid holdout size');
  const nonce=crypto.randomBytes(32).toString('hex'),corpus=semanticCorpus(p.family,count,1,nonce,previouslyExposedBases());
  manifest=Manifest.parse({version:1,kind:'split-qualification-workflow',original:p,runtime,configHash:hash(cfg),model:client.model,createdAt:new Date().toISOString(),nonce,
   ...(options.holdout===undefined?{}:{holdout:options.holdout}),development:corpus.development});
  id=hash(manifest);atomicJson(R('.court','evaluations','workflows',id,'manifest.json'),manifest);
 }
 const directory=R('.court','evaluations','workflows',id),stateFile=directory+'/state.json';
 let state=fs.existsSync(stateFile)?State.parse(read(stateFile)):State.parse({status:'running'});
 const save=()=>atomicJson(stateFile,state);
 const frozen=()=>{if(evaluationRuntimeDigest()!==runtime||hash(loadConfig())!==manifest.configHash||hash(read(directory+'/manifest.json'))!==id)throw new Error('Workflow inputs changed');};
 const result=()=>({id,procedure:state.procedure??p,assessment:{qualified:state.qualified??false,reasons:state.reason?[state.reason]:[]},pilot:state.pilot,holdout:state.holdout,status:state.status});
 if(state.status==='rejected'||state.status==='completed')return result();
 state.status='running';delete state.reason;save();
 try{
  if(!state.procedure){
   // The floor matches ProcedureSchema (threshold >= 0.5): the permissive variant
   // must itself be a valid procedure or the development loop cannot run at all.
   const thresholds=CALIBRATION_THRESHOLDS,permissive={...p,threshold:.5};
   type Cell={accepted:number;errors:number};
   const scores=new Map(thresholds.map(t=>[t,{accepted:0,errors:0,
    perOutcome:Object.fromEntries(outcomes.map(outcome=>[outcome,{accepted:0,errors:0}])) as Record<string,Cell>}]));
   for(const test of manifest.development){
    frozen();const journal=new EvaluationJournal(directory+'/development/'+hash(test.baseId)+'.json',hash({id,test}));
    const observed=await journal.step('jev-decision','jev',async()=>journal.interruptedDecision()?{actual:'refer',model:client.model,reason:'Interrupted development decision'}:
     evaluateDecision(test,permissive,client,jev.policy),v=>Decision.parse(v));
    if(observed.model!==client.model)throw new Error('Development model changed');
    for(const threshold of thresholds){const actual=outcomeAtThreshold(observed,permissive,threshold),score=scores.get(threshold)!;
     if(outcomes.includes(actual)){score.accepted++;const cell=score.perOutcome[actual];cell.accepted++;
      if(actual!==test.expected){score.errors++;cell.errors++;}}}
   }
   frozen();
   // Choose the threshold the holdout could actually certify, not the one with
   // the best point estimate. The gate is a one-sided 95% upper bound below one
   // per cent per binding outcome, and splitPreparation sizes the holdout so its
   // rarest binding outcome carries QUALIFICATION_TARGET_PER_OUTCOME accepted
   // decisions. A single error inside a sample that size already implies a bound
   // near one and a quarter per cent, so a threshold whose measured rate is a
   // few tenths of a per cent per outcome cannot pass however long the holdout
   // runs. Judging on the observed rate alone therefore selected 0.8 - four
   // errors in 432 accepted is 0.93%, inside one per cent as a point estimate and
   // outside it as a bound at holdout scale - and spent the pilot on a candidate
   // the standard could not certify. The rate the standard sets is judged where
   // it is measured: on the holdout, with the bound. Calibration projects the
   // development scores onto the holdout the pilot will size and applies the
   // same bound, so a threshold that cannot certify is refused before the pilot
   // rather than after it.
   const considered=thresholds.map(threshold=>projectThreshold(threshold,scores.get(threshold)!.perOutcome,outcomes,manifest.development.length));
   const acceptable=considered.filter(c=>c.admissible).sort((a,b)=>scores.get(b.threshold)!.accepted-scores.get(a.threshold)!.accepted||b.threshold-a.threshold);
   // An operator may pin the threshold. The pin is recorded with the projection
   // that would have refused it, and it buys nothing else: the pilot still screens
   // and the holdout still decides. It exists because a six hundred case
   // development sample cannot see a rate of a few tenths of one per cent, so the
   // choice between two thresholds that both measure clean there has to be made
   // on the pilot's evidence, and the workflow buys one pilot rather than two.
   const projected=considered.find(c=>c.threshold===pinned);
   atomicJson(directory+'/calibration.json',{scores:Object.fromEntries(scores),considered,
    selected:pinned??acceptable[0]?.threshold??null,...(pinned===undefined?{}:{pinned:true,projection:projected})});
   if(pinned===undefined&&!acceptable.length){state={...state,status:'rejected',reason:'No development threshold projects an error bound the holdout could certify',qualified:false};save();return result();}
   const threshold=pinned??acceptable[0].threshold,version=threshold===p.threshold?p.version:Math.max(p.version,...listProcedures().filter(x=>x.id===p.id).map(x=>x.version))+1;
   state.procedure=saveCandidate({...p,threshold,version});save();
  }
  const candidate=state.procedure;
  const calibration=read(directory+'/calibration.json');
  // A stepped-up threshold is recorded beside the calibrated one, so this check
  // accepts exactly the thresholds this workflow itself chose and nothing else.
  const chosen=[calibration.selected,calibration.stepUp?.to].filter((value:unknown):value is number=>typeof value==='number');
  if(!chosen.includes(candidate.threshold)||hash({...candidate,threshold:p.threshold,version:p.version})!==hash(p))throw new Error('Calibrated procedure changed');
  for(const evaluation of [state.pilot,state.holdout])if(evaluation&&fs.existsSync(R('.court','evaluations','split',evaluation,'invalidated.json'))){
   state={...state,status:'rejected',qualified:false,reason:'Evaluation invalidated; fresh qualification required'};save();return result();
  }
  const collect=async(preparedId:string)=>{
   frozen();const prepared=R('.court','evaluations','prepared',preparedId),plan=SplitPlanSchema.parse(read(prepared+'/plan.json')),frame=validateReferenceFrame(read(prepared+'/frame.json'));
   if(hash(plan)!==preparedId||!plan.frameSelection)throw new Error('Prepared workflow plan changed');
   const cases=[...sentinelCases(candidate.family),...selectReferenceFrame(frame,plan.frameSelection.count,plan.frameSelection.seed,plan.excludedBases).cases];
   return collectSplitEvaluationLocked(plan,cases,candidate,client,jev.policy,provider,cfg,{frame,startOnly:!fs.existsSync(R('.court','evaluations','split',preparedId,'manifest.json'))});
  };
  if(!state.pilot){const prepared=await prepareSplitEvaluationLocked(candidate,provider,cfg);state.pilot=prepared.id;save();}
  const pilot=await collect(state.pilot);
  // The pilot screens; the holdout qualifies. Demanding no error at all here is
  // stricter than the standard being screened for: at a few hundred accepted
  // decisions it rejects a candidate whose true error rate is a third of one per
  // cent more often than it passes one, while the holdout tolerates a one per
  // cent bound. Screen on the rate the standard actually sets.
  const observedErrorRate=(o:{n:number;errors:number})=>o.n?o.errors/o.n:1;
  if(pilot.assessment.coverage<.3||pilot.assessment.reasons.some(r=>r.startsWith('Mandatory sentinel'))){
   state={...state,status:'rejected',qualified:false,reason:'Pilot failed correctness, coverage or mandatory sentinels'};save();return result();
  }
  // The pilot cannot qualify accuracy, but a measured speed failure is sufficient
  // to stop automatic expenditure on a large untouched holdout for this candidate.
  // Read the assessment's own reasons rather than restating the arithmetic here:
  // a second copy of a rule is how a standard and its gate drift apart.
  if(pilot.assessment.reasons.some(r=>SPEED_REASONS.some(prefix=>r.startsWith(prefix)))){
   state={...state,status:'rejected',qualified:false,reason:'Pilot fast-path or total P95 speed screen failed; refine before fresh qualification'};save();return result();
  }
  // The development sample cannot see a sub-one-per-cent rate, so the pilot's own
  // recorded decisions decide whether this threshold is the one to buy a holdout
  // for. A threshold the pilot cannot support is raised before the holdout is paid
  // for, and the raised threshold gets its own pilot: the certificate binds the
  // pilot's procedure, so a step-up cannot reuse the pilot that found it.
  if((state.stepUps??0)<2){
   const pilotPlan=SplitPlanSchema.parse(read(R('.court','evaluations','prepared',state.pilot,'plan.json')));
   const eligible=pilotPlan.cases.filter(c=>c.split==='holdout');
   const replayed=replayPilot(R('.court','evaluations','split',state.pilot),eligible,candidate,calibration.considered.map((c:{threshold:number})=>c.threshold));
   const raised=selectStepUp(replayed.replays,calibration.considered.filter((c:{admissible:boolean})=>c.admissible).map((c:{threshold:number})=>c.threshold),candidate.threshold,outcomes,eligible.length);
   if(raised!==null){
    const version=Math.max(candidate.version,...listProcedures().filter(x=>x.id===candidate.id).map(x=>x.version))+1;
    state.procedure=saveCandidate({...candidate,threshold:raised,version});
    state.pilot=undefined;state.holdout=undefined;state.stepUps=(state.stepUps??0)+1;
    atomicJson(directory+'/calibration.json',{...calibration,stepUp:{from:candidate.threshold,to:raised,version}});
    save();return result();
   }
  }
  // A per-outcome rate above the one per cent the pilot screens on fails the
  // projected bound as well, so the step-up above has already had its chance to
  // raise the threshold; a failure here means no admitted threshold could carry
  // this pilot.
  if(pilot.assessment.perOutcome.some(o=>observedErrorRate(o)>.01)){
   state={...state,status:'rejected',qualified:false,reason:'Pilot failed correctness, coverage or mandatory sentinels'};save();return result();
  }
  if(!state.holdout){const prepared=await prepareSplitEvaluationLocked(candidate,provider,cfg,{pilot:state.pilot,holdout:manifest.holdout});state.holdout=prepared.id;save();}
  const outcome=await collect(state.holdout);frozen();
  state={...state,status:'completed',qualified:outcome.qualification?.qualified??false,reason:outcome.qualification?.reasons.join('; ')||undefined};save();return result();
 }catch(error){
  const message=error instanceof Error?error.message:'';
  if(['Timing pilot too variable','Pilot does not support','Pilot failed correctness','Semantic population exhausted'].some(prefix=>message.startsWith(prefix))){
   state={...state,status:'rejected',qualified:false,reason:'Pilot or reference population cannot support qualification'};save();return result();
  }
  state.status='pending';state.reason='Qualification workflow pending; existing checkpoints retained';
  try{atomicJson(directory+'/pending.json',{message:error instanceof Error?error.message:String(error),at:new Date().toISOString()});}catch{}
  save();
  throw Object.assign(new Error('Qualification workflow pending; resume '+id),{code:8});
 }
}
export async function resumeQualificationWorkflowLocked(id:string,client:DecisionClient,provider:LLMProvider,cfg:Config){
 const manifest=Manifest.parse(read(R('.court','evaluations','workflows',digest.parse(id),'manifest.json')));
 return qualificationWorkflowLocked(manifest.original,client,provider,cfg,{resume:id});
}
