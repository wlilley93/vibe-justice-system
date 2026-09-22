import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { root,setRoot,R } from '../paths.js';
import { type CasePacket,type Procedure,type Policy,type DecisionTrace,hash } from './types.js';
import { type DecisionClient,validateAnswer,isPinnedModel,abortable } from './jev.js';
import { INTAKE,missingEvidence,CONTRACTS,mandatoryReferral } from './procedures.js';
import { execute,branchAnswer,binding } from './engine.js';
import { sentinelCases,sentinelIds,type ReferenceCase } from './corpus.js';
import {qualificationCorpus} from './qualificationCorpus.js';
import { type EvaluationReport,type EvaluationRow,type BaselineIdentity } from './qualification.js';
import {baselineIdentity,pinnedBaseline} from './baseline.js';
import { activate,saveCandidate,listProcedures,suspend } from './registry.js';
import { authorityContext,identify,renderFastRuling } from './coordinator.js';
import { type LLMProvider,type Config } from '../llm/provider.js';
import { firstInstance } from '../court/bench.js';
import { kernelAllocator } from '../kernel/bridge.js';
import { fileRuling,type FileRulingInput } from '../court/store.js';
import { atomicJson } from '../court/transaction.js';

export async function evaluateDecision(test:ReferenceCase,p:Procedure,client:DecisionClient,policy:Policy):Promise<{actual:string;trace?:DecisionTrace;model:string;reason:string}>{
  const start=performance.now(),context=authorityContext(test.packet);
  const referral=mandatoryReferral(test.packet);
  if(referral)return {actual:'refer',model:client.model,reason:referral};
  try{
    const signal=AbortSignal.timeout(policy.deadlineMs);
    const response=await abortable(client.ask({record:test.packet,authority:context},{intake:INTAKE},signal),signal);
    if(response.model!==client.model)throw new Error('Jev model version mismatch');
    const family=branchAnswer(validateAnswer(INTAKE,response.answers.intake),.9);
    if(family!==p.family)return {actual:'refer',model:response.model,reason:family===null?'Uncertain intake':'Intake selected '+family};
    if(missingEvidence(test.packet,p.family).length)return {actual:'needs_evidence',model:response.model,reason:'Required evidence missing'};
    const remaining=policy.deadlineMs-(performance.now()-start);
    if(remaining<=0)return {actual:'refer',model:response.model,reason:'Intake exhausted the Jev deadline'};
    const packet={...test.packet,facts:[...test.packet.facts,'APPLICABLE AUTHORITY (court supplied): '+JSON.stringify(context)]};
    const trace=await execute(packet,p,client,policy,remaining,1);
    return {actual:trace.outcome.startsWith('@decide:')?trace.outcome.slice(8):trace.outcome==='@evidence'?'needs_evidence':'refer',trace,model:trace.model,reason:trace.reason||'Procedure selected '+trace.outcome};
  }catch{return {actual:'refer',model:client.model,reason:'Decision provider or validated response unavailable'};}
}

// Isolate ALL benchmark enactments from the real court. Reuse copies of build
// artifacts and the read-only pinned package checkout, never the real book.
async function isolated<T>(run:()=>Promise<T>):Promise<T>{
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
  }finally{setRoot(original);fs.rmSync(temp,{recursive:true,force:true});}
}

export async function benchmarkCase(test:ReferenceCase,p:Procedure,client:DecisionClient,policy:Policy,provider:LLMProvider,cfg:Config,baseline:BaselineIdentity):Promise<EvaluationRow>{
  const traditionalProvider=pinnedBaseline(provider,baseline);
  const prepare=()=>{const id=identify(test.packet);return {id,key:'evaluation:'+id.packetHash};};
  const fullBench=async(key:string,trace?:DecisionTrace)=>{
    const ctx=authorityContext(test.packet);
    const out=await firstInstance(traditionalProvider,cfg,'evaluation',{key,text:test.packet.question,facts:JSON.stringify(test.packet)},JSON.stringify({authority:ctx,trace}));
    return {question:test.packet.question,facts:'Synthetic evaluation record.',...out} as FileRulingInput;
  };
  let traditionalMs=0,jevMs=0,actual='refer';
  const traditional=async()=>isolated(async()=>{
    const start=performance.now(),{key}=prepare();
    const opinion=await fullBench(key);
    await fileRuling(await kernelAllocator(),'first-instance',key,'evaluation',opinion);
    traditionalMs=performance.now()-start;
  });
  const jev=async()=>isolated(async()=>{
    const start=performance.now(),{id,key}=prepare();
    const decision=await evaluateDecision(test,p,client,policy);actual=decision.actual;
    const opinion=decision.trace&&decision.trace.outcome.startsWith('@decide:')?
      renderFastRuling(test.packet,p,decision.trace,id.packetHash):await fullBench(key,decision.trace);
    // Referrals include traditional resolution. Evidence-request cases use the
    // conservative no-new-evidence fallback; external waiting time is not measured.
    await fileRuling(await kernelAllocator(),'first-instance',key,'evaluation',opinion);
    jevMs=performance.now()-start;
  });
  // Alternate ordering to avoid systematically favouring the second warm build.
  if(parseInt(hash(test.baseId).slice(0,2),16)%2){await traditional();await jev();}else{await jev();await traditional();}
  return {baseId:test.baseId,packetHash:hash(test.packet),split:test.split,expected:test.expected,actual,
    exactHit:false,mechanical:false,jevTotalMs:jevMs,traditionalTotalMs:traditionalMs,verifiedFiling:true,binding:binding(p,policy,client.model),baseline};
}

export async function qualifyProcedure(original:Procedure,client:DecisionClient,policy:Policy,provider:LLMProvider,cfg:Config,
  options:{development:number;holdout:number;progress?:(message:string)=>void}){
  if(!isPinnedModel(client.model))throw new Error('Qualification requires a pinned Jev model version');
  if(cfg.provider==='mock')throw new Error('Fixture provider timings cannot qualify a live procedure');
  for(const count of [options.development,options.holdout])if(!Number.isSafeInteger(count)||count<1)throw new Error('Evaluation counts must be positive integers');
  let baseline:BaselineIdentity;
  try{
    await provider.complete({promptName:'qualification-baseline-identity',caseId:'qualification',system:'Return only a readiness acknowledgment.',user:'Ready?'});
    baseline=baselineIdentity(provider,cfg.model);
  }catch{throw Object.assign(new Error('Qualification pending: traditional baseline identity unavailable'),{code:8});}
  const salt=crypto.randomUUID();
  const {development,holdout,population}=qualificationCorpus(original.family,options.development,options.holdout,salt);
  const thresholds=[.7,.8,.85,.9,.95,.98];
  const scores=new Map(thresholds.map(t=>[t,{accepted:0,errors:0}]));
  // Record at the most permissive threshold. Higher thresholds can only shorten
  // these routes, so exact question/state replay supplies their development runs.
  const permissive={...original,threshold:thresholds[0]};
  for(const [i,test] of development.entries()){
    const observed=await evaluateDecision(test,permissive,client,policy);
    for(const threshold of thresholds){
      let actual=observed.actual;
      if(observed.trace?.outcome.startsWith('@decide:')){
        if(observed.trace.entries.some(e=>e.active&&branchAnswer(e.answer,threshold)===null))actual='refer';
      }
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
  const manifest={procedure,model:client.model,baseline,policy,population,developmentBases:development.map(t=>t.baseId),salt,frozenAt,
    corpusDigest:hash({development,holdout})};
  const manifestId=hash(manifest);atomicJson(R('.court','evaluations',manifestId,'manifest.json'),manifest);
  const report:EvaluationReport={version:2,baseline,binding:binding(procedure,policy,client.model),model:client.model,procedureHash:hash(procedure),developmentBases:development.map(t=>t.baseId),frozenAt,startedAt:new Date().toISOString(),mandatorySentinels:sentinelIds(procedure.family),rows:[]};
  const tests=[...sentinelCases(procedure.family),...holdout];
  for(const [i,test] of tests.entries()){
    let row:EvaluationRow;
    try{row=await benchmarkCase(test,procedure,client,policy,provider,cfg,baseline);}
    catch {
      atomicJson(R('.court','evaluations',manifestId,'report.json'),report);
      atomicJson(R('.court','evaluations',manifestId,'failure.json'),{status:'pending',reason:'Evaluation provider or verified filing failed',baseId:test.baseId});
      throw Object.assign(new Error('Qualification incomplete: provider or verified filing failed; partial report retained at '+manifestId),{code:8});
    }
    report.rows.push(row);
    atomicJson(R('.court','evaluations',manifestId,'report.json'),report);
    options.progress?.(`evaluation ${i+1}/${tests.length}: expected ${row.expected}, got ${row.actual}`);
    // A mandatory failure cannot be repaired by collecting more successes. Keep
    // the result, reject this version, and save expensive baseline calls.
    if(test.split==='sentinel'&&row.actual!==row.expected){
      suspend(procedure.family,'Mandatory sentinel failed: '+test.baseId,binding(procedure,policy,client.model));
      break;
    }
  }
  const assessment=activate(procedure,policy,client.model,report);
  atomicJson(R('.court','evaluations',manifestId,'assessment.json'),assessment);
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
