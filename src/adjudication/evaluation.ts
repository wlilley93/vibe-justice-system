import {EvaluationDecisionSchema as DecisionSchema,type EvaluationDecision} from './decisionRecord.js';
import {IntakeRecordSchema,type IntakeRecord} from './intakeRecord.js';
import {outcomeAtThreshold} from './development.js';
import {benchReferralContext} from './referralContext.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {z} from 'zod';
import { root,setRoot,R } from '../paths.js';
import { type CasePacket,type Procedure,type Policy,type DecisionTrace,hash } from './types.js';
import {EvaluationJournal} from './evaluationJournal.js';
import { type DecisionClient,validateAnswer,isPinnedModel,abortable } from './jev.js';
import { INTAKE,missingEvidence,CONTRACTS,mandatoryReferral } from './procedures.js';
import { execute,branchAnswer,binding } from './engine.js';
import { sentinelCases,sentinelIds,type ReferenceCase } from './corpus.js';
import {qualificationCorpus} from './qualificationCorpus.js';
import { type EvaluationReport,type EvaluationRow,type BaselineIdentity,EvaluationRowSchema } from './qualification.js';
import {EvaluationManifestSchema,evaluationRuntimeDigest,validateEvaluationResume,previouslyExposedBases,type EvaluationManifest} from './evaluationRun.js';
import {baselineIdentity,pinnedBaseline} from './baseline.js';
import { activate,saveCandidate,listProcedures,suspend } from './registry.js';
import { authorityContext,identify,renderFastRuling } from './coordinator.js';
import { type LLMProvider,type Config } from '../llm/provider.js';
import { firstInstance } from '../court/bench.js';
import { kernelAllocator } from '../kernel/bridge.js';
import { fileRuling,type FileRulingInput } from '../court/store.js';
import { atomicJson } from '../court/transaction.js';

export async function evaluateDecision(test:ReferenceCase,p:Procedure,client:DecisionClient,policy:Policy):Promise<EvaluationDecision>{
  const start=performance.now(),context=authorityContext(test.packet);
  let intake:IntakeRecord|undefined;
  const referral=mandatoryReferral(test.packet);
  if(referral)return {actual:'refer',model:client.model,reason:referral};
  try{
    const signal=AbortSignal.timeout(policy.deadlineMs);
    const response=await abortable(client.ask({record:test.packet,authority:context},{intake:INTAKE},signal),signal);
    if(response.model!==client.model)throw new Error('Jev model version mismatch');
    const answer=validateAnswer(INTAKE,response.answers.intake);
    intake=IntakeRecordSchema.parse({question:INTAKE,state:{record:test.packet,authority:context},answer,model:response.model,ms:response.ms});
    const family=branchAnswer(answer,policy.intakeThreshold);
    if(family!==p.family)return {actual:'refer',intake,model:response.model,reason:family===null?'Uncertain intake':'Intake selected '+family};
    if(missingEvidence(test.packet,p.family).length)return {actual:'needs_evidence',intake,model:response.model,reason:'Required evidence missing'};
    const remaining=policy.deadlineMs-(performance.now()-start);
    if(remaining<=0)return {actual:'refer',intake,model:response.model,reason:'Intake exhausted the Jev deadline'};
    const packet={...test.packet,facts:[...test.packet.facts,'APPLICABLE AUTHORITY (court supplied): '+JSON.stringify(context)]};
    const trace=await execute(packet,p,client,policy,remaining,1);
    return {actual:trace.outcome.startsWith('@decide:')?trace.outcome.slice(8):trace.outcome==='@evidence'?'needs_evidence':'refer',trace,intake,model:trace.model,reason:trace.reason||'Procedure selected '+trace.outcome};
  }catch(error){
    // A decision-level event (deadline, unusable model output) is a referral the
    // court handles. A transport, billing or provider-contract failure is not a
    // decision: recording it as a referral would poison the qualification with
    // infrastructure noise. Those failures pause the run so it can resume.
    if(infrastructureFailure(error))throw error;
    return {actual:'refer',intake,model:client.model,reason:'Decision provider or validated response unavailable'};
  }
}

/** Provider/transport failures are not decision outcomes. Kept narrow: the
 * deadline abort and validated-output errors remain ordinary referrals. */
export function infrastructureFailure(error:unknown):boolean{
  if(error instanceof DOMException)return false;
  const message=error instanceof Error?error.message:'';
  if(message==='Jev execution deadline exceeded')return false;
  if(/^(Answer primitive mismatch|Invalid answer domain|Invalid probability distribution|Invalid selected choice|Score does not match distribution)/.test(message))return false;
  if(message.startsWith('Jev HTTP '))return true;
  if(message==='Jev model version mismatch'||message==='Incomplete Jev response'||message==='Invalid Jev usage')return true;
  if(error instanceof TypeError)return true;
  return false;
}

// Isolate ALL benchmark enactments from the real court. Reuse copies of build
// artifacts and the read-only pinned package checkout, never the real book.
async function isolated<T>(run:()=>Promise<T>,evidenceDirectory?:string):Promise<T>{
  const original=root(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-evaluation-'));
  try{
    for(const name of ['.justice','law','record','prompts','vjs.config.json','lean']){
      const source=path.join(original,name);if(!fs.existsSync(source))continue;
      fs.cpSync(source,path.join(temp,name),{recursive:true,filter:p=>!p.split(path.sep).includes('.lake')});
    }
    const packages=path.join(original,'lean/.lake/packages');
    if(fs.existsSync(packages)){
      fs.mkdirSync(path.join(temp,'lean/.lake'),{recursive:true});fs.symlinkSync(packages,path.join(temp,'lean/.lake/packages'),'dir');
      const build=path.join(original,'lean/.lake/build');if(fs.existsSync(build))fs.cpSync(build,path.join(temp,'lean/.lake/build'),{recursive:true});
    }
    setRoot(temp);return await run();
  }finally{
    try{
      // Preserve provider completions even when the temporary filing fails.
      if(evidenceDirectory&&fs.existsSync(path.join(temp,'.court'))){
        fs.mkdirSync(evidenceDirectory,{recursive:true,mode:0o700});fs.chmodSync(evidenceDirectory,0o700);
        fs.cpSync(path.join(temp,'.court'),path.join(evidenceDirectory,'court'),{recursive:true});
      }
    }finally{setRoot(original);fs.rmSync(temp,{recursive:true,force:true});}
  }
}


const OpinionSchema=z.object({question:z.string(),facts:z.string(),ruling:z.string(),reasoning:z.string(),lawApplied:z.array(z.string()),
  execution:z.object({packetHash:z.string().optional(),trace:z.string().optional(),method:z.string().optional(),procedure:z.string().optional(),model:z.string().optional(),verified:z.boolean().optional()}).strict().optional(),
}).strict();

export async function benchmarkCase(test:ReferenceCase,p:Procedure,client:DecisionClient,policy:Policy,provider:LLMProvider,cfg:Config,baseline:BaselineIdentity,checkpointDirectory:string):Promise<EvaluationRow>{
  const directory=path.resolve(checkpointDirectory);
  const journal=new EvaluationJournal(path.join(directory,'checkpoint.json'),hash({test,p,policy,model:client.model,baseline,cfg}));
  const traditionalProvider=pinnedBaseline(provider,baseline);
  const prepare=()=>{const id=identify(test.packet);return {id,key:'evaluation:'+id.packetHash};};
  const fullBench=async(key:string,decision?:z.infer<typeof DecisionSchema>)=>{
    const ctx=authorityContext(test.packet);
    const out=await firstInstance(traditionalProvider,cfg,'evaluation',{key,text:test.packet.question,facts:JSON.stringify(test.packet)},benchReferralContext(ctx,decision?.reason??'Jev is not configured',decision?.trace,policy,decision?.intake));
    return {question:test.packet.question,facts:'Synthetic evaluation record.',...out} as FileRulingInput;
  };
  let actual='refer';
  const leg=async(kind:'traditional'|'jev')=>{
    const evidence=path.join(directory,'attempts',kind+'-'+crypto.randomUUID());
    fs.mkdirSync(evidence,{recursive:true,mode:0o700});
    return isolated(async()=>{
      const prepared=await journal.step(`${kind}-prepare`,kind,async()=>prepare(),v=>{
        const parsed=z.object({key:z.string(),id:z.object({packetHash:z.string()}).passthrough()}).parse(v);
        return parsed;
      });
      let decision:z.infer<typeof DecisionSchema>|undefined;
      if(kind==='jev'){
        decision=await journal.step('jev-decision',kind,async()=>{
          if(journal.interruptedDecision())return {actual:'refer',model:client.model,reason:'Interrupted decision; no repeated Jev sampling'};
          let call=0;
          const recorded:DecisionClient={model:client.model,async ask(state,questions,signal){
            const file=path.join(evidence,`jev-${++call}.json`);
            atomicJson(file,{status:'started',state,questions,model:client.model});
            const response=await client.ask(state,questions,signal);
            atomicJson(file,{status:'completed',state,questions,response});return response;
          }};
          return evaluateDecision(test,p,recorded,policy);
        },v=>DecisionSchema.parse(v));
        actual=decision.actual;
      }
      const opinion=await journal.step(`${kind}-opinion`,kind,async()=>
        decision?.trace?.outcome.startsWith('@decide:')?
          renderFastRuling(test.packet,p,decision.trace,prepared.id.packetHash):await fullBench(prepared.key,decision),v=>OpinionSchema.parse(v));
      // Referrals include traditional resolution. Evidence requests conservatively
      // include the no-new-evidence fallback; external waiting is not measured.
      await journal.step(`${kind}-filing`,kind,async()=>{
        await fileRuling(await kernelAllocator(),'first-instance',prepared.key,'evaluation',opinion);
        fs.mkdirSync(evidence,{recursive:true,mode:0o700});fs.chmodSync(evidence,0o700);
        fs.cpSync(R('.justice'),path.join(evidence,'verified-record'),{recursive:true});
        fs.copyFileSync(R('lean','Vjs','Book.lean'),path.join(evidence,'Book.lean'));
        return null;
      },v=>z.null().parse(v));
    },evidence);
  };
  const traditional=()=>leg('traditional'),jev=()=>leg('jev');
  // Alternate ordering to avoid systematically favouring the second warm build.
  if(parseInt(hash(test.baseId).slice(0,2),16)%2){await traditional();await jev();}else{await jev();await traditional();}
  return {baseId:test.baseId,packetHash:hash(test.packet),split:test.split,expected:test.expected,actual,
    exactHit:false,mechanical:false,jevTotalMs:journal.elapsed('jev'),traditionalTotalMs:journal.elapsed('traditional'),verifiedFiling:true,binding:binding(p,policy,client.model),baseline};
}

export async function qualifyProcedure(original:Procedure,client:DecisionClient,policy:Policy,provider:LLMProvider,cfg:Config,
  options:{development:number;holdout:number;progress?:(message:string)=>void}){
  if(!isPinnedModel(client.model))throw new Error('Qualification requires a pinned Jev model version');
  if(cfg.provider==='mock')throw new Error('Fixture provider timings cannot qualify a live procedure');
  for(const count of [options.development,options.holdout])if(!Number.isSafeInteger(count)||count<1)throw new Error('Evaluation counts must be positive integers');
  let baseline:BaselineIdentity;
  try{
    await provider.complete({promptName:'qualification-baseline-identity',caseId:'qualification',system:'Return only a readiness acknowledgment.',user:'Ready?'});
    baseline=baselineIdentity(provider,cfg.model,cfg.traditionalFallbackModel);
  }catch{throw Object.assign(new Error('Qualification pending: traditional baseline identity unavailable'),{code:8});}
  const salt=crypto.randomUUID();
  const excludedBases=previouslyExposedBases();
  const {development,holdout,population}=qualificationCorpus(original.family,options.development,options.holdout,salt,excludedBases);
  const developmentDirectory=R('.court','evaluations',hash({kind:'development',salt,procedure:original,model:client.model}));
  atomicJson(path.join(developmentDirectory,'development.json'),{version:1,bases:development.map(c=>c.baseId),salt,procedure:original,model:client.model});
  const thresholds=[.4,.5,.6,.7,.8,.85,.9,.95,.98];
  const scores=new Map(thresholds.map(t=>[t,{accepted:0,errors:0}]));
  // Record at the most permissive threshold. Higher thresholds can only shorten
  // these routes, so exact question/state replay supplies their development runs.
  const permissive={...original,threshold:thresholds[0]};
  for(const [i,test] of development.entries()){
    const observed=await evaluateDecision(test,permissive,client,policy);
    atomicJson(path.join(developmentDirectory,'cases',test.baseId+'.json'),{test,observed});
    for(const threshold of thresholds){
      const actual=outcomeAtThreshold(observed,permissive,threshold);
      const score=scores.get(threshold)!;
      if((CONTRACTS[original.family].outcomes as readonly string[]).includes(actual)){score.accepted++;if(actual!==test.expected)score.errors++;}
    }
    options.progress?.(`development ${i+1}/${development.length}: ${observed.actual}`);
  }
  const candidates=thresholds.filter(t=>scores.get(t)!.errors===0).sort((a,b)=>scores.get(b)!.accepted-scores.get(a)!.accepted||b-a);
  const threshold=candidates[0]??.98;
  let procedure={...original,threshold};
  if(threshold!==original.threshold)procedure={...procedure,version:Math.max(original.version,...listProcedures().filter(p=>p.id===original.id).map(p=>p.version))+1};
  saveCandidate(procedure);
  const frozenAt=new Date().toISOString();
  const manifest=EvaluationManifestSchema.parse({version:1,procedure,model:client.model,baseline,policy,population,
    developmentCount:options.development,holdoutCount:options.holdout,developmentBases:development.map(t=>t.baseId),excludedBases,salt,frozenAt,
    corpusDigest:hash({development,holdout}),runtime:evaluationRuntimeDigest()});
  const manifestId=hash(manifest);atomicJson(R('.court','evaluations',manifestId,'manifest.json'),manifest);
  const report:EvaluationReport={version:2,baseline,binding:binding(procedure,policy,client.model),model:client.model,procedureHash:hash(procedure),developmentBases:development.map(t=>t.baseId),frozenAt,startedAt:new Date().toISOString(),mandatorySentinels:sentinelIds(procedure.family),rows:[]};
  atomicJson(R('.court','evaluations',manifestId,'report.json'),report);
  return continueEvaluation(manifestId,manifest,report,client,provider,cfg,options.progress);
}

export async function resumeEvaluation(id:string,client:DecisionClient,provider:LLMProvider,cfg:Config,progress?:(message:string)=>void){
  if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Invalid evaluation ID');
  const directory=R('.court','evaluations',id);
  if(fs.existsSync(path.join(directory,'invalidated.json')))throw new Error('Superseded evaluation cannot be resumed; evidence retained');
  if(fs.existsSync(path.join(directory,'assessment.json')))throw new Error('Completed qualification cannot be resumed');
  const input=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
  if(input.version!==1)throw new Error('Legacy evaluation lacks recoverable checkpoints; evidence retained, fresh qualification required');
  const {manifest,report,failedSentinel}=validateEvaluationResume(id,input,JSON.parse(fs.readFileSync(path.join(directory,'report.json'),'utf8')),evaluationRuntimeDigest());
  if(!cfg.jev||client.model!==manifest.model||hash(cfg.jev.policy)!==hash(manifest.policy)||cfg.model!==manifest.baseline.requestedModel||cfg.provider==='mock')throw new Error('Evaluation configuration changed');
  for(const row of report.rows){
    const file=path.join(directory,'cases',row.baseId,'row.json');
    if(!fs.existsSync(file)||hash(JSON.parse(fs.readFileSync(file,'utf8')))!==hash(row))throw new Error('Completed case checkpoint missing or changed');
  }
  if(!failedSentinel){
    try{
      await provider.complete({promptName:'qualification-resume-identity',caseId:'qualification',system:'Return only a readiness acknowledgment.',user:'Ready?'});
      if(hash(baselineIdentity(provider,cfg.model,cfg.traditionalFallbackModel))!==hash(manifest.baseline))throw new Error('Baseline changed');
    }catch{throw Object.assign(new Error('Qualification pending: traditional baseline unavailable or changed'),{code:8});}
  }
  atomicJson(path.join(directory,'resumes',crypto.randomUUID()+'.json'),{at:new Date().toISOString(),completed:report.rows.length,runtime:manifest.runtime,baseline:manifest.baseline});
  return continueEvaluation(id,manifest,report,client,provider,cfg,progress);
}

async function continueEvaluation(manifestId:string,manifest:EvaluationManifest,report:EvaluationReport,client:DecisionClient,provider:LLMProvider,cfg:Config,progress?:(message:string)=>void){
  const {tests,failedSentinel}=validateEvaluationResume(manifestId,manifest,report,evaluationRuntimeDigest());
  const {procedure,policy,baseline}=manifest;
  const directory=R('.court','evaluations',manifestId);
  atomicJson(path.join(directory,'run-status.json'),{state:'running',at:new Date().toISOString(),completed:report.rows.length});
  if(failedSentinel)suspend(procedure.family,'Mandatory sentinel failed: '+failedSentinel,report.binding);
  for(let i=report.rows.length;!failedSentinel&&i<tests.length;i++){
    const test=tests[i],caseDirectory=path.join(directory,'cases',test.baseId),rowFile=path.join(caseDirectory,'row.json');
    let row:EvaluationRow;
    try{
      row=fs.existsSync(rowFile)?EvaluationRowSchema.parse(JSON.parse(fs.readFileSync(rowFile,'utf8'))):
        await benchmarkCase(test,procedure,client,policy,provider,cfg,baseline,caseDirectory);
      // A completed case may have been saved just before the report write was
      // interrupted. Validate its exact frozen position rather than resampling it.
      if(row.baseId!==test.baseId||row.packetHash!==hash(test.packet)||row.expected!==test.expected||row.split!==test.split||
        row.binding!==report.binding||hash(row.baseline)!==hash(baseline)||!row.verifiedFiling)throw new Error('Case checkpoint does not match frozen position');
      atomicJson(rowFile,row);
    }
    catch {
      atomicJson(path.join(directory,'report.json'),report);
      const failure={status:'pending',reason:'Evaluation provider or verified filing failed',baseId:test.baseId,at:new Date().toISOString(),checkpoint:path.join(caseDirectory,'checkpoint.json')};
      atomicJson(path.join(directory,'failures',crypto.randomUUID()+'.json'),failure);
      atomicJson(path.join(directory,'failure.json'),failure);
      atomicJson(path.join(directory,'run-status.json'),{state:'pending',...failure,completed:report.rows.length});
      throw Object.assign(new Error('Qualification incomplete: provider or verified filing failed; partial report retained at '+manifestId),{code:8});
    }
    report.rows.push(row);
    atomicJson(R('.court','evaluations',manifestId,'report.json'),report);
    progress?.(`evaluation ${i+1}/${tests.length}: expected ${row.expected}, got ${row.actual}`);
    // A mandatory failure cannot be repaired by collecting more successes. Keep
    // the result, reject this version, and save expensive baseline calls.
    if(test.split==='sentinel'&&row.actual!==row.expected){
      suspend(procedure.family,'Mandatory sentinel failed: '+test.baseId,binding(procedure,policy,client.model));
      break;
    }
  }
  const assessment=activate(procedure,policy,client.model,report);
  atomicJson(R('.court','evaluations',manifestId,'assessment.json'),assessment);
  atomicJson(path.join(directory,'run-status.json'),{state:'completed',qualified:assessment.qualified,completed:report.rows.length,at:new Date().toISOString()});
  return {procedure,assessment,report: R('.court','evaluations',manifestId,'report.json')};
}

export async function checkSentinels(p:Procedure,client:DecisionClient,policy:Policy){
  const results=[];
  for(const test of sentinelCases(p.family)){
    const result=await evaluateDecision(test,p,client,policy);
    if(result.trace)atomicJson(R('.court','evaluations','sentinel-traces',result.trace.id+'.json'),result.trace);
    results.push({baseId:test.baseId,expected:test.expected,actual:result.actual,reason:result.reason,trace:result.trace?.id});
  }
  const failures=results.filter(r=>r.expected!==r.actual);
  if(failures.length)suspend(p.family,'Mandatory sentinel failed: '+failures.map(f=>f.baseId).join(', '),binding(p,policy,client.model));
  atomicJson(R('.court','procedures',p.family+'-sentinels.json'),{at:new Date().toISOString(),binding:binding(p,policy,client.model),results});
  return {passed:!failures.length,results};
}
