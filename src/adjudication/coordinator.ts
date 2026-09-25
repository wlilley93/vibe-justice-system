import {saveIntakeRecord,readIntakeRecord,type IntakeRecord} from './intakeRecord.js';
import {canonicalProjectionAuthority} from '../publication/projectionRuntime.js';
import {benchReferralContext} from './referralContext.js';
import {assertOpinionLength} from '../court/opinion.js';
import fs from 'node:fs';
import { R, justice } from '../paths.js';
import { readBook, genesisDigest } from '../kernel/book.js';
import { kernelAllocator } from '../kernel/bridge.js';
import { courtKeyAliases, lookup, readIndex, readJudgment, fileRuling, type Ruling, type FileRulingInput } from '../court/store.js';
import { atomicJson } from '../court/transaction.js';
import { firstInstance } from '../court/bench.js';
import { getProvider, loadConfig, type Config } from '../llm/provider.js';
import { type CasePacket, type DecisionTrace, type Procedure, type AdjudicationResult, DecisionTraceSchema, CasePacketSchema, substantive, hash, Families } from './types.js';
import { jevClient, type DecisionClient, validateAnswer, abortable } from './jev.js';
import { execute, branchAnswer } from './engine.js';
import { seed, INTAKE, MACHINERY_KEY_PREFIXES, missingEvidence, CONTRACTS, mandatoryReferral } from './procedures.js';
import { activeProcedure } from './registry.js';

export function authorityContext(packet:CasePacket) {
  const spec=fs.existsSync(justice('SPEC-LAW.md'))?fs.readFileSync(justice('SPEC-LAW.md'),'utf8'):'';
  const book=fs.existsSync(justice('book.json'))?readBook():[];
  const authorities=packet.authorityRefs.map(citation=>{
    if(citation==='SPEC-LAW')return {citation,text:spec};
    const code=loadConfig().citationCourtCode;
    const entry=book.find(e=>`[${e.year}] ${code} ${e.ordinal}`===citation);
    if(!entry||book.some(e=>(e.supersedes ?? []).some(c=>c.year===entry.year&&c.ordinal===entry.ordinal)))throw new Error('Missing or superseded authority: '+citation);
    const row=readIndex().find(r=>r.citation===citation), ruling=row?readJudgment(row.file):null;
    return {citation,entry,ruling};
  });
  return canonicalProjectionAuthority({jurisdiction:{genesis:genesisDigest(),code:loadConfig().citationCourtCode},spec,authorities},readIndex().map(r=>r.questionKey));
}
export function identify(packet:CasePacket){
  const authority=authorityContext(packet), packetHash=hash({packet:substantive(packet),authority});
  return {authority,packetHash,key:'case:'+packetHash};
}
export function renderFastRuling(packet:CasePacket,p:Procedure,trace:DecisionTrace,packetHash:string):FileRulingInput {
  const outcome=trace.outcome.slice(8);
  const texts:Record<string,string>={supported:'The record supports the completion claim.',contradicted:'The record affirmatively contradicts the completion claim.',within_scope:`The proposed operation by ${packet.actor} is within the supplied grant.`,outside_scope:`The proposed operation by ${packet.actor} is outside the supplied grant.`,satisfied:'The stated conditions are satisfied.',unsatisfied:'The stated condition rule is affirmatively not satisfied.'};
  if(!texts[outcome]||!(CONTRACTS[p.family].outcomes as readonly string[]).includes(outcome))throw new Error('Unrenderable disposition');
  const required=CONTRACTS[p.family].required as readonly string[];
  const findings=trace.entries.filter(e=>e.active&&required.includes(e.node)).map(e=>`${e.node}=${branchAnswer(e.answer,p.threshold)}`).join('; ');
  const opinion:FileRulingInput={question:packet.question,facts:`Structured record ${packetHash}. Evidence and submissions retained in the private court record.`,ruling:texts[outcome],
    reasoning:`Procedure ${p.id} version ${p.version} applies this rule: ${CONTRACTS[p.family].description} Active mandatory findings: ${findings}. The full active path, supplemental findings and original evidence are retained in trace ${trace.id}. These are model findings about supplied evidence, not mechanically proved facts.`,
    lawApplied:['SPEC-LAW',...packet.authorityRefs.filter(r=>r!=='SPEC-LAW')],execution:{packetHash,trace:trace.id,method:'jev',procedure:`${p.id}@${p.version}`,model:trace.model,verified:true}};
  assertOpinionLength(opinion);return opinion;
}
export interface CoordinatorDeps {
  config?:Config; client?:DecisionClient;
  active?:(family:ReturnType<typeof Families.parse>)=>Procedure|null;
  traditional?:(packet:CasePacket,key:string,context:string)=>Promise<Omit<FileRulingInput,'question'|'facts'>>;
  file?:(key:string,packet:CasePacket,input:FileRulingInput)=>Promise<Ruling>;
}

export async function adjudicate(input:unknown,explicitKey?:string,deps:CoordinatorDeps={},legacy=false):Promise<AdjudicationResult>{
  const started=performance.now(), packet=CasePacketSchema.parse(input);
  const keyAliases=explicitKey?courtKeyAliases(explicitKey):[];
  if(explicitKey)explicitKey=keyAliases[0];
  // Reserve structured explicit keys before model calls, including pending cases.
  const reservationFile=explicitKey?R('.court','case-keys',hash(explicitKey)+'.json'):undefined;
  const reservations=keyAliases.map(key=>({key,file:R('.court','case-keys',hash(key)+'.json')})).filter(r=>fs.existsSync(r.file));
  const hasReservation=reservations.length>0;
  const standing=explicitKey?lookup(explicitKey):null;
  // Unbound historical hits retain the old exact-key contract.
  if(standing&&!standing.execution?.packetHash&&!hasReservation)return {status:'resolved',method:'precedent',verified:true,key:explicitKey!,ruling:standing,trace:standing.execution?.trace};
  const identity=identify(packet), key=explicitKey??identity.key;
  for(const reservation of reservations){
    const reserved=JSON.parse(fs.readFileSync(reservation.file,'utf8'));
    if(reserved?.version!==1||reserved.key!==reservation.key||reserved.packetHash!==identity.packetHash)
      throw new Error('Question key already addresses a different structured record; use a distinct key or appeal');
  }
  const found=standing??lookup(key);
  if(found){
    if(found.execution?.packetHash&&found.execution.packetHash!==identity.packetHash)throw new Error('Question key already addresses a different structured record; use a distinct key or appeal');
    return {status:'resolved',method:'precedent',verified:true,key,ruling:found,trace:found.execution?.trace};
  }
  const cfg=deps.config??loadConfig();
  if(reservationFile&&!legacy&&!hasReservation)atomicJson(reservationFile,{version:1,key,packetHash:identity.packetHash});
  atomicJson(R('.court','cases',identity.packetHash+'.json'),{packet,authority:identity.authority});
  let intake:IntakeRecord|undefined,intakeId:string|undefined;
  let trace:DecisionTrace|undefined, procedure:Procedure|undefined, fast:FileRulingInput|undefined;
  let referral=mandatoryReferral(packet)??'Jev is not configured';
  const issue=hash({jurisdiction:identity.authority.jurisdiction,question:packet.question,relief:packet.relief,matter:packet.matter});
  const requestFile=R('.court','requests',issue+'.json');
  let unchangedResubmission=false, requestedFamily:Procedure['family']|undefined;
  if(packet.resubmissionOf){
    const previous=fs.existsSync(requestFile)?JSON.parse(fs.readFileSync(requestFile,'utf8')):null;
    if(!previous||previous.requestId!==packet.resubmissionOf)throw new Error('Unknown evidence request for this issue');
    unchangedResubmission=previous.packetHash===identity.packetHash;
    if(unchangedResubmission){
      const family=Families.safeParse(previous.family);if(family.success)requestedFamily=family.data;
      referral='Evidence resubmitted without substantive changes; first-instance referral';
      if(previous.intake){try{intake=readIntakeRecord(previous.intake);intakeId=previous.intake;}catch{return {status:'pending',key,method:'traditional',verified:false,reason:'Original intake record is unavailable or changed'};}}
      if(previous.trace){
        try{
          if(typeof previous.trace!=='string'||!/^[a-f0-9]{64}$/.test(previous.trace))throw new Error('Invalid trace reference');
          trace=DecisionTraceSchema.parse(JSON.parse(fs.readFileSync(R('.court','traces',previous.trace+'.json'),'utf8')));
          if(trace.id!==previous.trace||trace.outcome!=='@evidence'||(previous.traceHash&&previous.traceHash!==hash(trace)))throw new Error('Changed trace');
        }catch{return {status:'pending',key,method:'traditional',verified:false,reason:'Original evidence-request trace is unavailable or changed'};}
      }
    }
  }
  const requestEvidence=(missing:string[],method:'mechanical'|'jev'):AdjudicationResult|null=>{
    const previous=fs.existsSync(requestFile)?JSON.parse(fs.readFileSync(requestFile,'utf8')):null;
    if(previous&&(packet.resubmissionOf||previous.packetHash!==identity.packetHash))return null;
    const requestId=previous?.requestId??hash({issue,packetHash:identity.packetHash,missing});
    atomicJson(requestFile,{requestId,packetHash:identity.packetHash,missing,method,family:procedure?.family,intake:intakeId,trace:trace?.id,traceHash:trace?hash(trace):undefined});
    return {status:'needs_evidence',key,requestId,missing,verified:false,method,trace:trace?.id};
  };
  // Matter-First: the estate's own machinery is legislated, not litigated. The
  // known-class screen decides deterministically; the intake class decides the rest.
  if(MACHINERY_KEY_PREFIXES.some(prefix=>key.startsWith(prefix)))return {status:'instrument_required',key,reason:'Machinery question: legislate, do not litigate',verified:false,method:'mechanical'};
  if(cfg.jev&&!mandatoryReferral(packet)&&!unchangedResubmission){
    const client=deps.client??jevClient(cfg.jev.model), intakeStart=performance.now();
    try{
      const signal=AbortSignal.timeout(cfg.jev.policy.deadlineMs);
      const response=await abortable(client.ask({record:packet,authority:identity.authority}, {intake:INTAKE},signal),signal);
      if(response.model!==cfg.jev.model)throw new Error('Jev intake model version mismatch');
      const answer=validateAnswer(INTAKE,response.answers.intake);
      intake={question:INTAKE,state:{record:packet,authority:identity.authority},answer,model:response.model,ms:response.ms};
      intakeId=saveIntakeRecord(intake);
      const category=branchAnswer(answer,cfg.jev.policy.intakeThreshold);
      if(category==='machinery')return {status:'instrument_required',key,reason:'Machinery question: legislate, do not litigate',verified:false,method:'jev',trace:intakeId};
      const parsed=Families.safeParse(category);
      atomicJson(R('.court','intake',identity.packetHash+'.json'),{answer,model:response.model,ms:response.ms,authority:identity.authority,recordId:intakeId});
      if(parsed.success){
        const family=parsed.data;
        const active=deps.active?deps.active(family):activeProcedure(family,cfg.jev.policy,cfg.jev.model,cfg.model);
        procedure=active??seed(family);
        const missing=missingEvidence(packet,family);
        if(missing.length){
          // Absence checks request inputs; they do not decide merits or require a qualified procedure.
          if(cfg.jev.mode==='auto'){const result=requestEvidence(missing,'mechanical');if(result)return result;}
          referral='Missing evidence or evidence resubmission limit reached';
        }
        else{
          const remaining=cfg.jev.policy.deadlineMs-(performance.now()-intakeStart);
          if(remaining<=0)throw new Error('Jev execution budget exhausted at intake');
          // Full authority remains present through every focused follow-up.
          const executionPacket={...packet,facts:[...packet.facts,'APPLICABLE AUTHORITY (court supplied): '+JSON.stringify(identity.authority)]};
          trace=await execute(executionPacket,procedure,client,cfg.jev.policy,remaining,1);
          atomicJson(R('.court','traces',trace.id+'.json'),trace);
          if(trace.outcome==='@evidence'){
            if(active&&cfg.jev.mode==='auto'){const result=requestEvidence(['evidence establishing '+packet.question],'jev');if(result)return result;}
            referral='Evidence resubmission limit reached';
          }else if(trace.outcome.startsWith('@decide:')&&active&&cfg.jev.mode==='auto'&&trace.model===cfg.jev.model){
            fast=renderFastRuling(packet,procedure,trace,identity.packetHash);
          }else referral=trace.reason||(!active?'Procedure remains unqualified/shadow':'Procedure referred to first instance');
        }
      }else referral='No qualified family for this question';
    }catch(error){referral=error instanceof Error?error.message:'Jev failed';}
  }
  try{
    let opinion=fast;
    if(!opinion){
      const context=benchReferralContext(identity.authority,referral,trace,cfg.jev?.policy,intake);
      const traditional=deps.traditional??(async(p:CasePacket,k:string,c:string)=>firstInstance(await getProvider(cfg),cfg,p.matter,{key:k,text:p.question,facts:legacy?p.facts.join('\n'):JSON.stringify(p)},c));
      const out=await traditional(packet,key,context);
      opinion={question:packet.question,facts:legacy?packet.facts.join('\n'):`Structured record ${identity.packetHash}; source evidence is retained privately.`,...out,
        execution:{packetHash:legacy?undefined:identity.packetHash,trace:trace?.id,method:'traditional',verified:true}};
      atomicJson(R('.court','referrals',identity.packetHash+'.json'),{family:procedure?.family??requestedFamily,reason:referral,packetHash:identity.packetHash,trace:trace?.id,traceHash:trace?hash(trace):undefined,intake:intakeId});
    }
    if(intake){if(!intakeId)return {status:'pending',key,method:'traditional',verified:false,reason:'Intake record could not be retained'};opinion.execution={...opinion.execution,intake:intakeId};}
    const file=deps.file??(async(k,p,o)=>fileRuling(await kernelAllocator(),'first-instance',k,p.matter,o));
    const ruling=await file(key,packet,opinion);
    try {atomicJson(R('.court','timings',identity.packetHash+'.json'),{method:fast?'jev':'traditional',totalMs:performance.now()-started,jevMs:unchangedResubmission?0:trace?.elapsedMs??0});} catch { /* the ruling is already committed */ }
    return {status:'resolved',method:fast?'jev':'traditional',verified:true,key,ruling,trace:trace?.id};
  }catch(error){return {status:'pending',key,verified:false,method:fast?'jev':'traditional',trace:trace?.id,reason:error instanceof Error?error.message:'Court unavailable'};}
}
