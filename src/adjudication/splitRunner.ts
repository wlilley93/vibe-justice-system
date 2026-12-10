import {EvaluationDecisionSchema as DecisionSchema} from './decisionRecord.js';
import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {R} from '../paths.js';
import {withLock,assertLockHeld} from '../lock.js';
import {atomicJson,recoverFilings} from '../court/transaction.js';
import {loadConfig,type Config,type LLMProvider} from '../llm/provider.js';
import {CasePacketSchema,ProcedureSchema,PolicySchema,hash,type Procedure,type Policy} from './types.js';
import {type DecisionClient} from './jev.js';
import {sentinelCases,type ReferenceCase} from './corpus.js';
import {validateReferenceFrame,selectReferenceFrame} from './referenceFrame.js';
import {validateProcedure} from './procedures.js';
import {suspend,activateSplit} from './registry.js';
import {SplitSnapshotSchema,SplitQualificationSchema,qualificationScope,qualificationEvidenceHash,assessSplitQualification,type SplitQualification} from './splitQualification.js';
import {writeServingVerdict,servingQualified} from './splitQualification.js';
import {binding} from './engine.js';
import {EvaluationJournal} from './evaluationJournal.js';
import {evaluateDecision,benchmarkCase} from './evaluation.js';
import {evaluationRuntimeDigest,previouslyExposedBases} from './evaluationRun.js';
import {EvaluationRowSchema} from './qualification.js';
import {SplitPlanSchema,AccuracyRowSchema,AccuracyReportSchema,LatencyReportSchema,validateSplitPlan,latencySample,assessSplitEvidence,type SplitPlan} from './splitEvaluation.js';

const CaseSchema=z.object({baseId:z.string(),split:z.enum(['holdout','sentinel']),packet:CasePacketSchema,expected:z.string()}).strict();

const read=(file:string)=>JSON.parse(fs.readFileSync(file,'utf8'));
const pending=()=>Object.assign(new Error('Split evaluation pending; original checkpoints retained'),{code:8});

/** Internal collector: reference cases must come from the court's evaluator.
 * Not a caller-submitted qualification API. This owns the jurisdiction lock.
 * Only pilot-backed qualification plans can activate through the registry. */
export async function collectSplitEvaluation(input:SplitPlan,caseInput:ReferenceCase[],p:Procedure,client:DecisionClient,
 policy:Policy,provider:LLMProvider,cfg:Config,options:{waitMs?:number;frame?:unknown;startOnly?:boolean}={}){
 return withLock('split evaluation',()=>collectSplitEvaluationLocked(input,caseInput,p,client,policy,provider,cfg,options),{waitMs:options.waitMs});
}

/** Internal: caller owns the jurisdiction lock. */
export async function collectSplitEvaluationLocked(input:SplitPlan,caseInput:ReferenceCase[],p:Procedure,client:DecisionClient,
 policy:Policy,provider:LLMProvider,cfg:Config,options:{frame?:unknown;startOnly?:boolean}={}){
  assertLockHeld();recoverFilings();
  const runtime=evaluationRuntimeDigest(),prepared=SplitPlanSchema.parse(input);
  const frame=prepared.frameSelection?validateReferenceFrame(options.frame??read(R('.court','evaluations','frames',prepared.frameSelection.frameHash+'.json'))):undefined;
  const plan=validateSplitPlan(prepared,p,policy,client.model,runtime,frame),id=hash(plan);
  if(hash(cfg)!==hash(loadConfig())||cfg.provider==='mock'||!cfg.jev||cfg.jev.model!==client.model||hash(cfg.jev.policy)!==hash(policy)||
    cfg.model!==plan.baseline.requestedModel||cfg.traditionalFallbackModel!==plan.baseline.fallbackModel)
   throw new Error('Split evaluation configuration mismatch');
  if(plan.cases.some(c=>c.exactHit||c.mechanical))throw new Error('Exclude pre-resolved cases before model collection');
  const cases=z.array(CaseSchema).parse(caseInput);
  if(cases.length!==plan.cases.length||new Set(cases.map(c=>c.baseId)).size!==cases.length)throw new Error('Split reference cases changed');
  for(const c of plan.cases){
   const test=cases.find(t=>t.baseId===c.baseId);
   if(!test||hash(test.packet)!==c.packetHash||test.expected!==c.expected||test.split!==c.split)throw new Error('Split reference cases changed');
  }
  const directory=R('.court','evaluations','split',id),manifestFile=path.join(directory,'manifest.json');
  const configHash=hash(cfg),manifest={version:1,kind:'split-evaluation',plan,procedure:p,policy,cases,configHash,...(frame?{frame}:{})};
  if(options.startOnly){
   if(!frame)throw new Error('New split evaluations require a reference frame');
   if(fs.existsSync(manifestFile))throw new Error('Split evaluation already exists; use resume-split');
   const excluded=new Set(plan.excludedBases);
   if(previouslyExposedBases().some(base=>!excluded.has(base)))throw new Error('Split plan omits prior exposure exclusions');
  }
  if(fs.existsSync(path.join(directory,'invalidated.json')))throw new Error('Superseded split evaluation cannot resume');
  if(fs.existsSync(manifestFile)){
   if(hash(read(manifestFile))!==hash(manifest))throw new Error('Split manifest changed');
  }else atomicJson(manifestFile,manifest); // reserve all base identities before any model call
  const startedFile=path.join(directory,'started.json');
  if(!fs.existsSync(startedFile))atomicJson(startedFile,{startedAt:new Date().toISOString()});
  const {startedAt}=z.object({startedAt:z.string().datetime()}).strict().parse(read(startedFile));
  if(Date.parse(startedAt)<Date.parse(plan.frozenAt))throw new Error('Split run started before freeze');
  const accuracy: z.infer<typeof AccuracyRowSchema>[]=[],latency:z.infer<typeof EvaluationRowSchema>[]=[];
  const timed=new Set(latencySample(plan).map(c=>c.baseId));
  const ensureFrozen=()=>{
   if(hash(cfg)!==configHash||evaluationRuntimeDigest()!==runtime||hash(plan)!==id||client.model!==plan.model||hash(read(manifestFile))!==hash(manifest))
    throw new Error('Split evaluation inputs changed');
  };
  for(const identity of plan.cases){
   ensureFrozen();
   const test=cases.find(t=>t.baseId===identity.baseId)!,caseDir=path.join(directory,'cases',hash(test.baseId));
   const rowFile=path.join(caseDir,'row.json');
   try{
    let actual:string;
    if(timed.has(test.baseId)){
     const row=EvaluationRowSchema.parse(fs.existsSync(rowFile)?read(rowFile):
      await benchmarkCase(test,p,client,policy,provider,cfg,plan.baseline,caseDir));
     const {jevTotalMs,traditionalTotalMs,verifiedFiling,baseline,...decision}=row;
     if(hash({...identity,actual:row.actual,binding:plan.binding})!==hash(decision)||!verifiedFiling||hash(baseline)!==hash(plan.baseline))
      throw new Error('Saved benchmark changed');
     ensureFrozen();atomicJson(rowFile,row);latency.push(row);actual=row.actual;
    }else{
     const journal=new EvaluationJournal(path.join(caseDir,'checkpoint.json'),hash({id,test}));
     const decision=await journal.step('jev-decision','jev',async()=>{
      if(journal.interruptedDecision())return {actual:'refer',model:plan.model,reason:'Interrupted decision; no repeated Jev sampling'};
      let call=0;
      const recorded:DecisionClient={model:client.model,async ask(state,questions,signal){
       const file=path.join(caseDir,`jev-${++call}.json`);
       atomicJson(file,{status:'started',state,questions,model:client.model});
       const response=await client.ask(state,questions,signal);
       atomicJson(file,{status:'completed',state,questions,response});return response;
      }};
      return evaluateDecision(test,p,recorded,policy);
     },value=>DecisionSchema.parse(value));
     if(decision.model!==plan.model)throw new Error('Saved decision model changed');
     actual=decision.actual;ensureFrozen();
    }
    const row=AccuracyRowSchema.parse({...identity,actual,binding:plan.binding});
    accuracy.push(row);
    atomicJson(path.join(directory,'progress.json'),{state:'running',completed:accuracy.length,total:plan.cases.length});
    if(identity.split==='sentinel'&&actual!==identity.expected){
     suspend(p.family,'Mandatory sentinel failed: '+identity.baseId,plan.binding);
     atomicJson(path.join(directory,'invalidated.json'),{reason:'Mandatory sentinel failed',baseId:identity.baseId});
     break;
    }
   }catch(error){
    // Silent failures cost whole runs: keep the message privately beside the state.
    atomicJson(path.join(directory,'progress.json'),{state:'pending',completed:accuracy.length,baseId:identity.baseId});
    try{atomicJson(path.join(directory,'failure.json'),{baseId:identity.baseId,message:error instanceof Error?error.message:String(error),at:new Date().toISOString()});}catch{}
    throw pending();
   }
  }
  ensureFrozen();
  const completionFile=path.join(directory,'completed.json');
  if(!fs.existsSync(completionFile))atomicJson(completionFile,{completedAt:new Date().toISOString()});
  const {completedAt}=z.object({completedAt:z.string().datetime()}).strict().parse(read(completionFile));
  const metadata={version:1,planHash:id,startedAt,completedAt};
  const accuracyReport=AccuracyReportSchema.parse({...metadata,kind:'accuracy-evidence',rows:accuracy});
  const latencyReport=LatencyReportSchema.parse({...metadata,kind:'latency-evidence',rows:latency});
  atomicJson(path.join(directory,'accuracy.json'),accuracyReport);atomicJson(path.join(directory,'latency.json'),latencyReport);
  const assessment=assessSplitEvidence(plan,accuracyReport,latencyReport,p,policy,client.model,runtime,frame);
  let qualification:ReturnType<typeof assessSplitQualification>|undefined;
  // Placeholder until serving verification is charged: the fast-path figure is
  // the measured one, and qualification stays false either way.
  if(plan.pilotEvidence)qualification={...assessment,fastVerifiedP95:assessment.fastJevP95,qualified:false,scope:qualificationScope(p)};
  if(plan.pilotEvidence&&assessment.passesMeasuredGates&&!fs.existsSync(path.join(directory,'invalidated.json'))){
   const pilotDirectory=R('.court','evaluations','split',plan.pilotEvidence.id);
   if(fs.existsSync(path.join(pilotDirectory,'invalidated.json')))throw new Error('Qualification pilot was invalidated');
   const pilotManifest=read(path.join(pilotDirectory,'manifest.json'));
   const pilot=SplitSnapshotSchema.parse({plan:pilotManifest.plan,frame:pilotManifest.frame,
    accuracy:read(path.join(pilotDirectory,'accuracy.json')),latency:read(path.join(pilotDirectory,'latency.json'))});
   ensureFrozen();
   const evidence:SplitQualification={version:3,kind:'split-qualification',scope:qualificationScope(p),
    evaluation:{plan,frame,accuracy:accuracyReport,latency:latencyReport},pilot,verification:[]};
   const evidenceHash=qualificationEvidenceHash(evidence),evidenceFile=path.join(directory,'serving-evidence.json');
   atomicJson(evidenceFile,evidence);
   const verdictInput={report:evidenceHash,procedure:hash(p),binding:binding(p,policy,client.model),model:client.model,baseline:plan.baseline.requestedModel};
   // Serving reads the recorded verdict rather than reassessing the certificate.
   // Charge every paired Jev timing what that lookup actually costs, and keep
   // completed measurements across recovery instead of retrying for faster ones.
   // The provisional record lets each timing below measure a lookup; activation
   // writes the authoritative verdict once verification is inside the evidence.
   writeServingVerdict({...verdictInput,qualified:false,reasons:['provisional: serving verification timings not yet charged']});
   for(const row of latencyReport.rows){
    const file=path.join(directory,'verification',hash(row.baseId)+'.json');
    let timing;
    if(fs.existsSync(file))timing=read(file);
    else{
     const start=performance.now();
     servingQualified(verdictInput);
     timing={baseId:row.baseId,evidenceHash,ms:performance.now()-start};
     atomicJson(file,timing);
   }
    const verified=SplitQualificationSchema.shape.verification.element.parse(timing);
    if(verified.baseId!==row.baseId||verified.evidenceHash!==evidenceHash)throw new Error('Serving timing changed');
    evidence.verification.push(verified);ensureFrozen();
   }
   qualification=activateSplit(p,policy,client.model,evidence,runtime);
   atomicJson(path.join(directory,'qualification.json'),qualification);
  }
  atomicJson(path.join(directory,'assessment.json'),assessment);
  atomicJson(path.join(directory,'progress.json'),{state:'completed',completed:accuracy.length,total:plan.cases.length,passesMeasuredGates:assessment.passesMeasuredGates});
  return {id,directory,assessment,...(qualification?{qualification}:{})};
}


const SplitManifestSchema=z.object({version:z.literal(1),kind:z.literal('split-evaluation'),plan:SplitPlanSchema,
 procedure:ProcedureSchema,policy:PolicySchema,cases:z.array(CaseSchema),configHash:z.string().regex(/^[a-f0-9]{64}$/),frame:z.unknown().optional()}).strict();

/** Load only an existing frozen run. The collector reacquires the lock and
 * rechecks the entire saved manifest before touching a provider. */
export async function resumeSplitEvaluation(id:string,client:DecisionClient,provider:LLMProvider,cfg:Config,options:{waitMs?:number}={}){
 if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Invalid split evaluation ID');
 const manifest=SplitManifestSchema.parse(read(R('.court','evaluations','split',id,'manifest.json')));
 if(hash(manifest.plan)!==id)throw new Error('Split manifest ID changed');
 if(manifest.plan.frameSelection&&!manifest.frame)throw new Error('Frozen reference frame missing');
 if(manifest.configHash!==hash(cfg))throw new Error('Split evaluation configuration changed');
 return collectSplitEvaluation(manifest.plan,manifest.cases,validateProcedure(manifest.procedure),client,manifest.policy,provider,cfg,{...options,frame:manifest.frame});
}

/** Start only a frame-backed plan; reconstruct packets and labels internally.
 * Exposure checks and reservation happen together under the collector's lock.
 * Pilot evidence is required for qualification and automatic activation. */
export async function startSplitEvaluation(input:unknown,frameInput:unknown,p:Procedure,client:DecisionClient,
 provider:LLMProvider,cfg:Config,options:{waitMs?:number}={}){
 const plan=SplitPlanSchema.parse(input),frame=validateReferenceFrame(frameInput);
 if(!plan.frameSelection)throw new Error('New split evaluations require a reference frame');
 if(!cfg.jev)throw new Error('Configure jev before evaluation');
 const selected=selectReferenceFrame(frame,plan.frameSelection.count,plan.frameSelection.seed,plan.excludedBases);
 const cases=[...sentinelCases(p.family),...selected.cases];
 return collectSplitEvaluation(plan,cases,validateProcedure(p),client,cfg.jev.policy,provider,cfg,{...options,frame,startOnly:true});
}
