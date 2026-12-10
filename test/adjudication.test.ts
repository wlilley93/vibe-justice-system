import {splitReportFor,fixtureRuntime} from './helpers/splitQualification.js';
import { describe,it,expect,beforeEach,afterEach,vi } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { setRoot } from '../src/paths.js';
import { CasePacketSchema, DEFAULT_POLICY, hash, type Question, type Answer, type Procedure } from '../src/adjudication/types.js';
import { seed, validateProcedure, validateRefinement } from '../src/adjudication/procedures.js';
import { execute,binding,routeAnswer } from '../src/adjudication/engine.js';
import * as executable from '../src/adjudication/executable.js';
import { validateAnswer, abortable, jevClient, isPinnedModel, type DecisionClient } from '../src/adjudication/jev.js';
import { adjudicate,identify } from '../src/adjudication/coordinator.js';
import { fileRuling,lookup } from '../src/court/store.js';
import { loadConfig } from '../src/llm/provider.js';
import { assessReport,upperErrorBound,type EvaluationReport } from '../src/adjudication/qualification.js';
import { activate as activateLegacy,activateSplit,activeProcedure,saveCandidate,suspend } from '../src/adjudication/registry.js';
import { sentinelCases,sentinelIds } from '../src/adjudication/corpus.js';

import {outcomeAtThreshold} from '../src/adjudication/development.js';
import { replayTrace } from '../src/adjudication/replay.js';

let root:string;
beforeEach(()=>{
  root=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-adjudication-'));setRoot(root);
  fs.mkdirSync(path.join(root,'.justice'));fs.mkdirSync(path.join(root,'law'));
  fs.writeFileSync(path.join(root,'law/genesis.md'),'test jurisdiction');
  fs.writeFileSync(path.join(root,'.justice/book.json'),'[]');fs.writeFileSync(path.join(root,'.justice/SPEC-LAW.md'),'Decide only the question asked.');
  fs.writeFileSync(path.join(root,'vjs.config.json'),JSON.stringify({provider:'mock',citationCourtCode:'TST',maxJsonRepairs:0}));
});
afterEach(()=>{fs.rmSync(root,{recursive:true,force:true});vi.restoreAllMocks();});
const packet=()=>CasePacketSchema.parse({schemaVersion:1,question:'Did the agent dispatch the letter?',actor:'agent',evidence:[{id:'result',kind:'tool-result',source:'fixture',content:'Dispatch succeeded.'}]});
function answer(q:Question,choice:string):Answer {
  if(q.type==='noul')return {type:'noul',noul:choice==='true'?.99:.01};
  const keys=q.type==='choice'?Object.keys(q.criteria):q.criteria.map((_,i)=>String(i));
  const probabilities=Object.fromEntries(keys.map(k=>[k,k===choice?1:0]));
  return q.type==='choice'?{type:'choice',choice,confidence:1,probabilities}:{type:'score',score:Number(choice),confidence:1,probabilities};
}
function client(overrides:Record<string,string>={},observe?:(state:any,questions:Record<string,Question>)=>void):DecisionClient {
  return {model:'jev-1.13.0',async ask(state,questions){observe?.(state,questions);return {model:'jev-1.13.0',inputTokens:100,ms:1,
    answers:Object.fromEntries(Object.entries(questions).map(([id,q])=>[id,answer(q,overrides[id]??(id==='intake'?'completion':id==='stage'?'dispatch':'yes'))]))};}};
}
const jevConfig=()=>({...loadConfig(),jev:{model:'jev-1.13.0',mode:'auto' as const,policy:DEFAULT_POLICY}});
const stubFile=async(key:string,p:ReturnType<typeof packet>,input:any)=>fileRuling({allocate:async()=> '[2026] TST 1'},'first-instance',key,p.matter,input);
const traditional=vi.fn(async()=>({ruling:'Traditional ruling.',reasoning:'The full bench considered the record.',lawApplied:['SPEC-LAW']}));

describe('adaptive graph',()=>{
  it('records exact rendered questions and rejects changed replay inputs while retaining legacy replay',async()=>{
    const sent=new Map<string,Question>(),p=seed('completion');
    const trace=await execute(packet(),p,client({},(_state,questions)=>{
      for(const [id,q] of Object.entries(questions))sent.set(id,structuredClone(q));
    }));
    for(const entry of trace.entries){
      expect(entry.question).toEqual(sent.get(entry.node));
      expect(hash(entry.question)).toBe(entry.questionHash);
      expect(hash({state:entry.state,question:entry.question,model:trace.model,procedure:trace.procedureHash})).toBe(entry.inputHash);
    }
    expect(trace.entries.find(e=>e.node==='result')!.question!.instructions).toContain('fallible model finding');
    expect((await replayTrace(trace,p)).matches).toBe(true);
    const changed=structuredClone(trace);changed.entries[0].question!.instructions='Invented question';
    await expect(replayTrace(changed,p)).rejects.toThrow('input binding mismatch');
    changed.entries[0].questionHash=hash(changed.entries[0].question);
    await expect(replayTrace(changed,p)).rejects.toThrow('input binding mismatch');
    const legacy=structuredClone(trace);legacy.entries.forEach(e=>delete e.question);
    expect((await replayTrace(legacy,p)).matches).toBe(true);
  });
  it('refers declared disputes before a model can disregard them',async()=>{
    const p=packet();p.disputedFacts=['The decisive receipt is contested'];
    const ask=vi.fn();const c={model:'jev-1.13.0',ask};
    const trace=await execute(p,seed('completion'),c);
    expect(trace.outcome).toBe('@refer');expect(trace.reason).toContain('disputed');
    expect(ask).not.toHaveBeenCalled();
  });
  it('seeds boolean condition semantics without mutating historical procedures or allowing proposal substitution',()=>{
    const original=seed('conditions',2),current=seed('conditions');
    expect(hash(seed('conditions',1))).toBe('1c8e55f3b5b9bc07c36413b43a4d02e8b8b402bdda105ccf9c45a77483010f77');
    expect(hash(original)).toBe('771de6a0b9d0354e4b1e7f5712cc70690a2d7aa4659764240c79e1a9b6c85ddf');
    for(const p of [seed('conditions',1),original,current])expect(validateProcedure(p)).toEqual(p);
    expect(current.id).toBe('conditions-evidence-v3');expect(current.contractHash).toBe(original.contractHash);
    expect(hash(current.nodes.find(n=>n.id==='result')!.question)).not.toBe(hash(original.nodes.find(n=>n.id==='result')!.question));
    expect(()=>validateRefinement({...current,id:original.id,version:2},original)).toThrow('mandatory');
    expect(()=>validateRefinement({...original,id:current.id,version:2},current)).toThrow('mandatory');
    const malicious=structuredClone(current);malicious.nodes.find(n=>n.id==='result')!.question.instructions='Missing facts mean false.';
    expect(()=>validateProcedure(malicious)).toThrow('mandatory');
  });
  it('keeps legacy seeds replayable while refined seeds separate applicability from merits',()=>{
    const old=seed('completion',1),current=seed('completion',2);
    expect(validateProcedure(old)).toEqual(old);
    expect(validateProcedure(current)).toEqual(current);
    expect(current.id).not.toBe(old.id);expect(current.contractHash).toBe(old.contractHash);
    // Agent proposals still cannot substitute even an approved newer mandatory
    // question into the source procedure; the separately seeded version is fresh.
    expect(()=>validateRefinement({...current,id:old.id,version:old.version+1},old)).toThrow('mandatory');
  });
  it('broad and lazy schedules reach the same disposition; irrelevant answers do not vote',async()=>{
    const p=seed('completion');
    const broad=await execute(packet(),p,client({draft:'no'}));
    const lazy=await execute(packet(),p,client(),{...DEFAULT_POLICY,schedule:'lazy'});
    expect(broad.outcome).toBe('@decide:supported');expect(lazy.outcome).toBe(broad.outcome);
    expect(broad.path).toEqual(['fit','stage','match','result']);
    expect(broad.entries.find(e=>e.node==='draft')?.active).toBe(false);
    expect(broad.rounds).toBeLessThan(lazy.rounds);
  });
  it('does not make uncertainty a veto when every answer selects the same route',async()=>{
    const p=seed('completion');p.nodes.find(n=>n.id==='fit')!.edges.yes='context';
    const context={...structuredClone(p.nodes.find(n=>n.id==='draft')!),id:'context',edges:{yes:'stage',no:'stage',unknown:'stage'}};
    p.nodes.push(context);
    const ordinary=client(),uncertain:DecisionClient={model:ordinary.model,async ask(...args){
      const response=await ordinary.ask(...args);
      if(response.answers.context)response.answers.context={type:'choice',choice:'yes',confidence:.5,probabilities:{yes:.5,no:.5,unknown:0}};
      return response;
    }};
    expect((await execute(packet(),p,uncertain)).outcome).toBe('@decide:supported');
    context.edges.no='@refer';
    expect((await execute(packet(),p,uncertain)).reason).toContain('Uncertain finding: context');
    // Even a constant route cannot waive a mandatory predicate's confidence.
    p.nodes.find(n=>n.id==='fit')!.edges={yes:'stage',no:'stage',unknown:'stage'};
    const uncertainFit:DecisionClient={model:ordinary.model,async ask(...args){
      const response=await ordinary.ask(...args);
      if(response.answers.fit)response.answers.fit={type:'choice',choice:'yes',confidence:.5,probabilities:{yes:.5,no:.5,unknown:0}};
      return response;
    }};
    const result=await execute(packet(),p,uncertainFit);
    expect(result.outcome).toBe('@refer');expect(result.reason).toContain('Contract prerequisite absent or inconsistent: fit');
  });
  it('combines confidence only for equivalent routes, including evidence requests',async()=>{
    const p=seed('completion'),ordinary=client();
    const c:DecisionClient={model:ordinary.model,async ask(...args){
      const r=await ordinary.ask(...args);
      if(r.answers.match)r.answers.match={type:'choice',choice:'no',confidence:.48,probabilities:{yes:.06,no:.48,unknown:.46}};
      return r;
    }};
    const broad=await execute(packet(),p,c),lazy=await execute(packet(),p,c,{...DEFAULT_POLICY,schedule:'lazy'});
    expect(broad.outcome).toBe('@evidence');expect(lazy.outcome).toBe(broad.outcome);
    expect((await replayTrace(broad,p)).matches).toBe(true);
    expect(broad.entries.find(e=>e.node==='match')!.answer).toMatchObject({probabilities:{yes:.06,no:.48,unknown:.46}});
    const answer={type:'choice' as const,choice:'yes',confidence:.5,probabilities:{yes:.5,no:.5}};
    expect(routeAnswer({yes:'a',no:'b'},answer,.5)).toBeNull();
    expect(routeAnswer({yes:'a',no:'a'},answer,1)).toBe('a');
    expect(routeAnswer({yes:'a',no:'b',unknown:'a'},{type:'choice',choice:'yes',confidence:.5,probabilities:{yes:.5,no:.12,unknown:.4}},.9)).toBeNull();
  });
  it('calibrates grouped routes without relaxing mandatory finding thresholds',async()=>{
    const p=seed('completion');p.threshold=.7;
    p.nodes.find(n=>n.id==='fit')!.edges.yes='context';
    p.nodes.push({...structuredClone(p.nodes.find(n=>n.id==='draft')!),id:'context',edges:{yes:'stage',no:'stage',unknown:'@refer'}});
    const ordinary=client(),c:DecisionClient={model:ordinary.model,async ask(...args){
      const r=await ordinary.ask(...args);
      if(r.answers.context)r.answers.context={type:'choice',choice:'yes',confidence:.48,probabilities:{yes:.48,no:.46,unknown:.06}};
      return r;
    }};
    const trace=await execute(packet(),p,c);
    expect(trace.outcome).toBe('@decide:supported');
    expect(outcomeAtThreshold({actual:'supported',trace},p,.9)).toBe('supported');
    expect(outcomeAtThreshold({actual:'supported',trace},p,.95)).toBe('refer');
    expect((await execute(packet(),{...p,threshold:.95},c)).outcome).toBe('@refer');
  });
  it('calibrates thresholds using actual routing gates rather than all active dependencies',async()=>{
    const p=seed('completion');p.threshold=.7;
    const context={...structuredClone(p.nodes.find(n=>n.id==='draft')!),id:'context',edges:{yes:'@refer',no:'@evidence',unknown:'@refer'}};
    p.nodes.push(context);p.nodes.find(n=>n.id==='result')!.dependencies.push('context');
    const ordinary=client(),c:DecisionClient={model:ordinary.model,async ask(...args){
      const r=await ordinary.ask(...args);
      if(r.answers.context)r.answers.context={type:'choice',choice:'yes',confidence:.5,probabilities:{yes:.5,no:.5,unknown:0}};
      return r;
    }};
    const trace=await execute(packet(),p,c),observed={actual:'supported',trace};
    expect(trace.entries.find(e=>e.node==='context')!.active).toBe(true);
    expect(trace.path).not.toContain('context');
    expect(outcomeAtThreshold(observed,p,.95)).toBe('supported');
    expect((await execute(packet(),{...p,threshold:.95},c)).outcome).toBe('@decide:supported');
    context.edges={yes:'stage',no:'stage',unknown:'stage'};p.nodes.find(n=>n.id==='fit')!.edges.yes='context';
    const constant=await execute(packet(),p,c);
    expect(outcomeAtThreshold({actual:'supported',trace:constant},p,.95)).toBe('supported');
    constant.entries.find(e=>e.node==='fit')!.answer={type:'choice',choice:'yes',confidence:.8,probabilities:{yes:.8,no:.2,unknown:0}};
    expect(outcomeAtThreshold({actual:'supported',trace:constant},p,.95)).toBe('refer');
    expect(()=>outcomeAtThreshold({actual:'supported',trace:constant},p,.6)).toThrow('cannot lower');
  });
  it('follow-ups carry selected findings and retain counterevidence',async()=>{
    const p=packet();p.evidence.push({id:'opposition',kind:'statement',source:'defendant',content:'The receipt is disputed.'});
    let checked=false;
    await execute(p,seed('completion'),client({},(state,qs)=>{
      if(qs.result){checked=true;expect(qs.result.instructions).toContain('dispatch');expect(qs.result.instructions).toContain('fallible model finding');expect(state.record.evidence).toEqual(p.evidence);}
    }));expect(checked).toBe(true);
  });
  it('changed routing facts activate a different path',async()=>{
    const trace=await execute(packet(),seed('completion'),client({fit:'unknown'}));
    expect(trace.outcome).toBe('@refer');expect(trace.path).toEqual(['fit']);
    expect(trace.entries.filter(e=>e.active).map(e=>e.node)).toEqual(['fit']);
  });
  it('does not let a candidate route around the contract',async()=>{
    const p=seed('completion');p.nodes.find(n=>n.id==='fit')!.edges.yes='@decide:supported';
    const trace=await execute(packet(),p,client());expect(trace.outcome).toBe('@refer');expect(trace.reason).toContain('Contract');
  });
  it('rejects refinements that retain mandatory questions but bypass them on one outcome',()=>{
    const original=seed('scope'),candidate=structuredClone(original);candidate.version++;
    candidate.nodes.find(n=>n.id==='match')!.edges.yes='@decide:outside_scope';
    expect(()=>validateRefinement(candidate,original)).toThrow('bypasses mandatory');
    candidate.nodes.find(n=>n.id==='match')!.edges.yes='result';
    expect(validateRefinement(candidate,original)).toEqual(candidate);
  });
  it('fails closed on cycles, unknown edges and changed mandatory predicates',()=>{
    const p=seed('completion');p.nodes[0].edges.yes='fit';expect(()=>validateProcedure(p)).toThrow('Cyclic');
    p.nodes[0].edges.yes='missing';expect(()=>validateProcedure(p)).toThrow('Unknown node');
    const revised=seed('completion');revised.version=2;revised.nodes[0].question.instructions='Always answer yes';
    expect(()=>validateRefinement(revised,seed('completion'))).toThrow('mandatory');
  });
  it('rejects provider version drift and malformed answers',async()=>{
    const c=client();const ask=c.ask;c.ask=async(...args)=>({...await ask(...args),model:'jev-9.0.0'});
    expect((await execute(packet(),seed('completion'),c)).reason).toContain('version');
    expect(()=>validateAnswer(seed('completion').nodes[0].question,{type:'choice',choice:'yes',confidence:1,probabilities:{yes:1}})).toThrow();
  });
  it('respects round and input budgets without dropping required evidence',async()=>{
    expect((await execute(packet(),seed('completion'),client(),{...DEFAULT_POLICY,schedule:'lazy',maxRounds:1})).outcome).toBe('@refer');
    const large=packet();large.facts=['x'.repeat(2000)];
    expect((await execute(large,seed('completion'),client(),{...DEFAULT_POLICY,maxRequestBytes:1024})).reason).toContain('context');
  });
});

describe('court coordinator',()=>{
  beforeEach(()=>traditional.mockClear());
  it('returns available trace references and methods for evidence requests and pending decisions',async()=>{
    const deps={config:jevConfig(),active:()=>seed('completion')};
    const evidence=await adjudicate(packet(),'traced-evidence',{...deps,client:client({result:'unknown'}),traditional,file:stubFile});
    expect(evidence).toMatchObject({status:'needs_evidence',verified:false,method:'jev',trace:expect.any(String)});
    expect(traditional).not.toHaveBeenCalled();
    const failedBench=await adjudicate(packet(),'traced-provider',{...deps,client:client({fit:'unknown'}),traditional:async()=>{throw new Error('Provider unavailable');},file:stubFile});
    expect(failedBench).toMatchObject({status:'pending',verified:false,method:'traditional',trace:expect.any(String)});
    const failedFiling=await adjudicate(packet(),'traced-kernel',{...deps,client:client(),traditional,file:async()=>{throw new Error('Kernel unavailable');}});
    expect(failedFiling).toMatchObject({status:'pending',verified:false,method:'jev',trace:expect.any(String)});
    for(const result of [evidence,failedBench,failedFiling]){
      expect(fs.existsSync(path.join(root,'.court/traces',result.trace+'.json'))).toBe(true);
      expect(lookup(result.key)).toBeNull();
    }
    const missing=packet();missing.question='Was another letter dispatched?';missing.evidence=[];
    const mechanical=await adjudicate(missing,'mechanical-evidence',{...deps,client:client(),traditional,file:stubFile});
    expect(mechanical).toMatchObject({status:'needs_evidence',verified:false,method:'mechanical'});
    expect(mechanical.trace).toBeUndefined();
  });
  it('opens first instance exactly once for declared disputes, without Jev calls',async()=>{
    const p=packet();p.disputedFacts=['The receipt is disputed'];
    const ask=vi.fn();
    const result=await adjudicate(p,'disputed',{config:jevConfig(),client:{model:'jev-1.13.0',ask},traditional,file:stubFile,active:()=>seed('completion')});
    expect(result.status).toBe('resolved');if(result.status==='resolved')expect(result.method).toBe('traditional');
    expect(ask).not.toHaveBeenCalled();expect(traditional).toHaveBeenCalledTimes(1);
    expect(traditional.mock.calls[0][0].disputedFacts).toEqual(p.disputedFacts);
  });
  it('exact legacy hits invoke neither model',async()=>{
    await stubFile('settled',packet(),{question:'old',facts:'old',ruling:'standing',reasoning:'basis',lawApplied:[],execution:{trace:hash('saved-trace'),method:'traditional',verified:true}});
    const c=client();c.ask=vi.fn(c.ask);
    const result=await adjudicate(packet(),'settled',{client:c,traditional});
    expect(result.status).toBe('resolved');expect((result as any).method).toBe('precedent');expect(result.trace).toBe(hash('saved-trace'));expect(c.ask).not.toHaveBeenCalled();expect(traditional).not.toHaveBeenCalled();
  });
  it('keys ignore matter IDs and model versions but include substantive evidence',()=>{
    const p=packet(),first=identify(p);p.matter='another-matter';expect(identify(p).key).toBe(first.key);
    p.evidence[0].content='Dispatch failed.';expect(identify(p).key).not.toBe(first.key);
  });
  it('shadow cannot issue a fast ruling; qualified auto can',async()=>{
    const cfg=jevConfig();cfg.jev.mode='shadow' as any;
    const shadow=await adjudicate(packet(),'shadow',{config:cfg,client:client(),traditional,file:stubFile,active:()=>seed('completion')});
    expect((shadow as any).method).toBe('traditional');expect(traditional).toHaveBeenCalledTimes(1);
    const fast=await adjudicate(packet(),'fast',{config:jevConfig(),client:client(),traditional,file:stubFile,active:()=>seed('completion')});
    expect((fast as any).method).toBe('jev');expect(traditional).toHaveBeenCalledTimes(1);
  });
  it('retains intake-only routing findings for fallback and the filed record',async()=>{
    const p=packet();const result=await adjudicate(p,'intake-only',{config:jevConfig(),client:client({intake:'other'}),traditional,file:stubFile,active:()=>null});
    expect(result).toMatchObject({status:'resolved',method:'traditional'});
    const context=JSON.parse(traditional.mock.calls[0][2]);
    expect(context.jev.intake).toMatchObject({state:{record:p},model:'jev-1.13.0',answer:{choice:'other'}});
    expect(context.jev.intake.question.criteria.other).toBeDefined();
    const ruling=lookup('intake-only')!;expect(ruling.execution?.intake).toMatch(/^[a-f0-9]{64}$/);
    const {readIntakeRecord}=await import('../src/adjudication/intakeRecord.js');
    expect(readIntakeRecord(ruling.execution!.intake!)).toEqual(context.jev.intake);
  });
  it('a Jev failure opens traditional first instance exactly once',async()=>{
    const c=client();c.ask=async()=>{throw new Error('offline');};
    const result=await adjudicate(packet(),'fallback',{config:jevConfig(),client:c,traditional,file:stubFile});
    expect((result as any).method).toBe('traditional');expect(traditional).toHaveBeenCalledTimes(1);
  });
  it('sends lossless shared state to fallback while preserving the original appeal trace',async()=>{
    const {expandTrace}=await import('../src/adjudication/traceContext.js');
    const cfg=jevConfig();cfg.jev.policy={...cfg.jev.policy,referralTraceEncoding:'shared-state-v1'};
    const result=await adjudicate(packet(),'compact-fallback',{config:cfg,client:client({fit:'unknown'}),traditional,file:stubFile,active:()=>seed('completion')});
    expect((result as any).method).toBe('traditional');expect(traditional).toHaveBeenCalledTimes(1);
    const context=JSON.parse(traditional.mock.calls[0][2]);
    expect(context.jev.trace.encoding).toBe('shared-state-v1');
    const original=JSON.parse(fs.readFileSync(path.join(root,'.court','traces',(result as any).trace+'.json'),'utf8'));
    expect(original.encoding).toBeUndefined();expect(expandTrace(context.jev.trace)).toEqual(original);
    expect(original.entries.some((entry:any)=>!entry.active)).toBe(true);
  });
  it('supplies exactly reconstructable authority and trace context to the real referral path',async()=>{
    const {expandReferralContext}=await import('../src/adjudication/referralContext.js');
    const {expandTrace}=await import('../src/adjudication/traceContext.js');
    fs.writeFileSync(path.join(root,'.justice/SPEC-LAW.md'),'Complete governing text. '.repeat(300));
    const cfg=jevConfig();cfg.jev.policy={...cfg.jev.policy,referralTraceEncoding:'shared-authority-v2'};
    const p=packet();p.authorityRefs=['SPEC-LAW'];
    const result=await adjudicate(p,'authority-fallback',{config:cfg,client:client({fit:'unknown'}),traditional,file:stubFile,active:()=>seed('completion')});
    expect((result as any).method).toBe('traditional');expect(traditional).toHaveBeenCalledTimes(1);
    const encoded=JSON.parse(traditional.mock.calls[0][2]);expect(encoded.encoding).toBe('shared-authority-v2');
    const restored=expandReferralContext(encoded);
    expect(restored.authority).toEqual(identify(p).authority);
    const original=JSON.parse(fs.readFileSync(path.join(root,'.court/traces',(result as any).trace+'.json'),'utf8'));
    expect(expandTrace((restored.jev as any).trace)).toEqual(original);
    expect(traditional.mock.calls[0][0]).toEqual(p);
  });
  it('requests mechanically absent evidence before qualification and refers the one resubmission',async()=>{
    const p=packet();p.evidence=[];
    const deps={config:jevConfig(),client:client(),traditional,file:stubFile,active:()=>null};
    const first=await adjudicate(p,undefined,deps);
    expect(first).toMatchObject({status:'needs_evidence',method:'mechanical',verified:false,missing:['evidence']});
    expect(traditional).not.toHaveBeenCalled();expect(lookup(first.key)).toBeNull();
    expect(await adjudicate(p,undefined,deps)).toEqual(first);
    if(first.status!=='needs_evidence')throw new Error('Expected evidence request');
    const second=await adjudicate({...p,resubmissionOf:first.requestId},undefined,deps);
    expect(second).toMatchObject({status:'resolved',method:'traditional'});
    expect(traditional).toHaveBeenCalledTimes(1);
  });
  it('keeps shadow missing-evidence cases on the traditional bench',async()=>{
    const p=packet();p.evidence=[];const cfg=jevConfig();cfg.jev.mode='shadow' as any;
    const result=await adjudicate(p,undefined,{config:cfg,client:client(),traditional,file:stubFile,active:()=>null});
    expect(result).toMatchObject({status:'resolved',method:'traditional'});
    expect(traditional).toHaveBeenCalledTimes(1);
  });
  it('does not let unqualified model findings request evidence or issue rulings',async()=>{
    const result=await adjudicate(packet(),undefined,{config:jevConfig(),client:client({result:'unknown'}),traditional,file:stubFile,active:()=>null});
    expect(result).toMatchObject({status:'resolved',method:'traditional'});
    expect(traditional).toHaveBeenCalledTimes(1);
  });
  it('refers an unchanged evidence resubmission without new Jev sampling and preserves its trace',async()=>{
    const c=client({result:'unknown'});const ask=vi.spyOn(c,'ask');
    const deps={config:jevConfig(),client:c,traditional,file:stubFile,active:()=>seed('completion')};
    const first=await adjudicate(packet(),undefined,deps);
    if(first.status!=='needs_evidence'||!first.trace)throw new Error('Expected traced evidence request');
    const calls=ask.mock.calls.length;
    const saved=JSON.parse(fs.readFileSync(path.join(root,'.court/traces',first.trace+'.json'),'utf8'));
    const second=await adjudicate({...packet(),resubmissionOf:first.requestId},undefined,deps);
    expect(second).toMatchObject({status:'resolved',method:'traditional',trace:first.trace});
    expect(ask).toHaveBeenCalledTimes(calls);expect(traditional).toHaveBeenCalledTimes(1);
    const referral=JSON.parse(fs.readFileSync(path.join(root,'.court/referrals',identify(packet()).packetHash+'.json'),'utf8'));
    expect(referral.family).toBe('completion');
    expect(JSON.parse(traditional.mock.calls[0][2]).jev).toMatchObject({referral:'Evidence resubmitted without substantive changes; first-instance referral',trace:saved});
  });
  it.each(['missing','changed'])('keeps an unchanged resubmission pending with a %s original trace',async mode=>{
    const c=client({result:'unknown'});const ask=vi.spyOn(c,'ask');
    const deps={config:jevConfig(),client:c,traditional,file:stubFile,active:()=>seed('completion')};
    const first=await adjudicate(packet(),undefined,deps);
    if(first.status!=='needs_evidence'||!first.trace)throw new Error('Expected traced evidence request');
    const calls=ask.mock.calls.length,file=path.join(root,'.court/traces',first.trace+'.json');
    if(mode==='missing')fs.rmSync(file);
    else{const trace=JSON.parse(fs.readFileSync(file,'utf8'));trace.reason='changed';fs.writeFileSync(file,JSON.stringify(trace));}
    const result=await adjudicate({...packet(),resubmissionOf:first.requestId},undefined,deps);
    expect(result).toMatchObject({status:'pending',verified:false});
    expect(ask).toHaveBeenCalledTimes(calls);expect(traditional).not.toHaveBeenCalled();
  });
  it('evaluates genuinely new evidence on resubmission',async()=>{
    const c=client({result:'unknown'});const deps={config:jevConfig(),client:c,traditional,file:stubFile,active:()=>seed('completion')};
    const first=await adjudicate(packet(),undefined,deps);
    if(first.status!=='needs_evidence')throw new Error('Expected evidence request');
    const supplied=packet();supplied.evidence.push({id:'receipt',kind:'tool-result',source:'fixture',content:'Additional dispatch receipt.'});supplied.resubmissionOf=first.requestId;
    const next=client();const ask=vi.spyOn(next,'ask');
    const result=await adjudicate(supplied,undefined,{...deps,client:next});
    expect(result).toMatchObject({status:'resolved',method:'jev'});expect(ask).toHaveBeenCalled();expect(traditional).not.toHaveBeenCalled();
  });
  it('allows one evidence resubmission then opens first instance',async()=>{
    const p=packet();p.evidence=[];
    const deps={config:jevConfig(),client:client(),traditional,file:stubFile,active:()=>seed('completion')};
    const first=await adjudicate(p,undefined,deps);expect(first.status).toBe('needs_evidence');
    if(first.status!=='needs_evidence')throw new Error('Expected evidence request');
    p.resubmissionOf=first.requestId;
    const second=await adjudicate(p,undefined,deps);expect((second as any).method).toBe('traditional');expect(traditional).toHaveBeenCalledTimes(1);
  });
  it('refuses an explicit structured key for changed facts',async()=>{
    const deps={traditional,file:stubFile};await adjudicate(packet(),'bound',deps);
    const changed=packet();changed.evidence[0].content='Changed';
    await expect(adjudicate(changed,'bound',deps)).rejects.toThrow('different structured record');
  });
  it('binds a structured explicit key while pending and permits an unchanged retry',async()=>{
    const failed=vi.fn(async()=>{throw new Error('Provider unavailable');});
    expect((await adjudicate(packet(),'pending-bound',{traditional:failed})).status).toBe('pending');
    const changed=packet();changed.evidence[0].content='Changed';
    await expect(adjudicate(changed,'pending-bound',{traditional:failed})).rejects.toThrow('different structured record');
    await expect(adjudicate(changed,'pending-bound',{traditional:failed},true)).rejects.toThrow('different structured record');
    expect(failed).toHaveBeenCalledTimes(1);
    expect((await adjudicate(packet(),'pending-bound',{traditional,file:stubFile})).status).toBe('resolved');
  });
  it('retains the key reservation if storing the packet fails',async()=>{
    fs.mkdirSync(path.join(root,'.court'),{recursive:true});
    const cases=path.join(root,'.court/cases');fs.writeFileSync(cases,'unavailable');
    await expect(adjudicate(packet(),'write-failure',{traditional,file:stubFile})).rejects.toThrow();
    expect(traditional).not.toHaveBeenCalled();fs.rmSync(cases);
    const changed=packet();changed.evidence[0].content='Changed';
    await expect(adjudicate(changed,'write-failure',{traditional,file:stubFile})).rejects.toThrow('different structured record');
    expect((await adjudicate(packet(),'write-failure',{traditional,file:stubFile})).status).toBe('resolved');
  });
  it('binds explicit keys for evidence requests without blocking derived-key resubmission',async()=>{
    const p=packet();p.evidence=[];
    const deps={config:jevConfig(),client:client(),traditional,file:stubFile,active:()=>seed('completion')};
    const first=await adjudicate(p,'evidence-bound',deps);
    if(first.status!=='needs_evidence')throw new Error('Expected evidence request');
    const supplied=packet();supplied.resubmissionOf=first.requestId;
    await expect(adjudicate(supplied,'evidence-bound',deps)).rejects.toThrow('different structured record');
    expect((await adjudicate(supplied,undefined,deps)).status).toBe('resolved');
  });
  it('a kernel failure leaves no verified ruling',async()=>{
    const result=await adjudicate(packet(),'pending',{traditional,file:async()=>{throw new Error('Lean unavailable');}});
    expect(result.status).toBe('pending');expect(result.verified).toBe(false);expect(lookup('pending')).toBeNull();
  });
});

function reportFor(p:Procedure):EvaluationReport{
  const b=binding(p,DEFAULT_POLICY,'jev-1.13.0');
  const baseline={provider:'cli' as const,requestedModel:'fixture-baseline-1',observedModels:['fixture-baseline-1']};
  const rows=Array.from({length:600},(_,i)=>({baseId:'case-'+i,packetHash:hash(i),split:'holdout' as const,expected:i%2?'contradicted':'supported',actual:i%2?'contradicted':'supported',exactHit:false,mechanical:false,jevTotalMs:20,traditionalTotalMs:100,verifiedFiling:true,binding:b,baseline}));
  return {version:2,baseline,binding:b,model:'jev-1.13.0',procedureHash:hash(p),developmentBases:['dev'],frozenAt:'2026-01-01T00:00:00.000Z',startedAt:'2026-01-02T00:00:00.000Z',mandatorySentinels:sentinelIds('completion'),rows:[...rows,...sentinelCases('completion').map(c=>({baseId:c.baseId,packetHash:hash(c.packet),split:'sentinel' as const,expected:c.expected,actual:c.expected,exactHit:false,mechanical:false,jevTotalMs:20,traditionalTotalMs:100,verifiedFiling:true,binding:b,baseline}))]};
}
describe('qualification and registry',()=>{
  it('rejects reports without a baseline identity and rows with baseline drift',()=>{
    const p=seed('completion'),old=reportFor(p);
    expect(()=>assessReport({...old,version:1},p,DEFAULT_POLICY,'jev-1.13.0')).toThrow();
    const drift=reportFor(p);drift.rows[0].baseline={...drift.baseline,observedModels:[...drift.baseline.observedModels,'unexpected-helper']};
    expect(assessReport(drift,p,DEFAULT_POLICY,'jev-1.13.0').reasons).toContain('Traditional baseline model drift');
  });
  it('requires an exact numeric model release, not a version-looking alias',()=>{
    expect(isPinnedModel('jev-1.13.0')).toBe(true);
    for(const alias of ['jev-latest','jev-1.latest','jev-1.13','jev-1.13.0-latest','jev-1.13.0/alias'])expect(isPinnedModel(alias)).toBe(false);
  });
  it('uses exact confidence bounds; a small perfect pilot is insufficient',()=>{
    expect(upperErrorBound(0,298)).toBeGreaterThan(.01);expect(upperErrorBound(0,299)).toBeLessThan(.01);
    expect(upperErrorBound(1,300)).toBeGreaterThan(.01);
    const p=seed('completion'),r=reportFor(p);r.rows=r.rows.filter((_,i)=>i<20||i>=600);
    expect(assessReport(r,p,DEFAULT_POLICY,'jev-1.13.0').qualified).toBe(false);
  });
  it('retains legacy reports as development evidence without granting activation',()=>{
    const p=seed('completion');expect(activateLegacy(p,DEFAULT_POLICY,'jev-1.13.0',reportFor(p)).qualified).toBe(false);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
  });
  it('automatically activates a qualifying version and suspends on a sentinel failure',()=>{
    const p=seed('completion');expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(true);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toEqual(p);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','different-baseline')).toBeNull();
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-latest','fixture-baseline-1')).toBeNull();
    suspend('completion','unrelated candidate failure','different-binding');
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')?.version).toBe(p.version);
    suspend('completion','sentinel failure');expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(false);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
  });
  it('invalidates activation when the measured fallback prompt changes or disappears',()=>{
    const prompt=path.join(root,'prompts','judge-first-instance.md');
    fs.mkdirSync(path.dirname(prompt));fs.writeFileSync(prompt,'Original measured fallback prompt');
    const p=seed('completion'),report=reportFor(p);
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(true);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toEqual(p);
    fs.writeFileSync(prompt,'Different fallback instructions');
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    expect(assessReport(report,p,DEFAULT_POLICY,'jev-1.13.0').qualified).toBe(false);
    fs.rmSync(prompt);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
  });
  it('rejects a changed executable without a declared version bump, but permits new court records',()=>{
    const fingerprint=vi.spyOn(executable,'executableDigest').mockReturnValue('a'.repeat(64));
    const p=seed('completion'),report=splitReportFor(p);
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',report,fixtureRuntime).qualified).toBe(true);
    fs.writeFileSync(path.join(root,'.justice/book.json'),'[{"new":"ruling"}]');
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toEqual(p);
    fingerprint.mockReturnValue('b'.repeat(64));
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    expect(()=>activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',report,fixtureRuntime)).toThrow();
  });
  it('invalidates activation when fallback execution settings change',()=>{
    const p=seed('completion'),report=reportFor(p),file=path.join(root,'vjs.config.json');
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(true);
    const cfg=JSON.parse(fs.readFileSync(file,'utf8'));
    fs.writeFileSync(file,JSON.stringify({...cfg,maxJsonRepairs:2}));
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    expect(assessReport(report,p,DEFAULT_POLICY,'jev-1.13.0').qualified).toBe(false);
  });
  it('invalidates activation when an explicit baseline fallback policy is added or changed',()=>{
    const p=seed('completion'),report=reportFor(p),file=path.join(root,'vjs.config.json');
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(true);
    const cfg=JSON.parse(fs.readFileSync(file,'utf8'));
    fs.writeFileSync(file,JSON.stringify({...cfg,provider:'cli',traditionalFallbackModel:'claude-opus-4-8'}));
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    expect(assessReport(report,p,DEFAULT_POLICY,'jev-1.13.0').qualified).toBe(false);
    const changed=reportFor(p);
    fs.writeFileSync(file,JSON.stringify({...cfg,provider:'cli',traditionalFallbackModel:'claude-sonnet-4-8'}));
    expect(assessReport(changed,p,DEFAULT_POLICY,'jev-1.13.0').qualified).toBe(false);
  });
  it('invalidates qualification when Codex transport, effort or trusted context changes',()=>{
    const file=path.join(root,'vjs.config.json'),source=path.join(root,'trusted-instructions.md');
    fs.writeFileSync(source,'Reviewed context');
    const pin={path:source,sha256:crypto.createHash('sha256').update('Reviewed context').digest('hex')};
    const cfg={...JSON.parse(fs.readFileSync(file,'utf8')),provider:'codex',codex:{modelProvider:'local',effort:'medium',instructionPins:[pin]}};
    delete cfg.traditionalFallbackModel;
    fs.writeFileSync(file,JSON.stringify(cfg));
    const p=seed('completion');
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(true);
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toEqual(p);
    for(const change of [{effort:'low'},{endpoint:'ws://127.0.0.1:10500'},{modelProvider:'different'},{timeoutMs:1000}]){
      fs.writeFileSync(file,JSON.stringify({...cfg,codex:{...cfg.codex,...change}}));
      expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    }
    fs.writeFileSync(file,JSON.stringify(cfg));fs.writeFileSync(source,'Changed context');
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    fs.writeFileSync(file,JSON.stringify({...cfg,codex:{...cfg.codex,instructionPins:[{...pin,sha256:crypto.createHash('sha256').update('Changed context').digest('hex')}]}}));
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
  });
  it('requires fresh qualification for shared-state referral encoding',()=>{
    const p=seed('completion'),report=reportFor(p);
    expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p),fixtureRuntime).qualified).toBe(true);
    for(const encoding of ['shared-state-v1','shared-authority-v2'] as const){
      const compactPolicy={...DEFAULT_POLICY,referralTraceEncoding:encoding};
      expect(activeProcedure('completion',compactPolicy,'jev-1.13.0','fixture-baseline-1')).toBeNull();
      expect(assessReport(report,p,compactPolicy,'jev-1.13.0').qualified).toBe(false);
    }
    expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toEqual(p);
  });
  it('rejects leakage, duplicate packets, forged sentinel sets and version drift',()=>{
    const p=seed('completion');
    for(const edit of [(r:EvaluationReport)=>{r.developmentBases.push(r.rows[0].baseId);},(r:EvaluationReport)=>{r.rows[1].packetHash=r.rows[0].packetHash;},(r:EvaluationReport)=>{r.mandatorySentinels=['trivial'];},(r:EvaluationReport)=>{r.model='jev-2.0.0';}]){
      const r=reportFor(p);edit(r);expect(assessReport(r,p,DEFAULT_POLICY,'jev-1.13.0').qualified).toBe(false);
    }
  });
  it('keeps candidates inactive and prevents overwriting a version',()=>{
    const p=seed('completion');saveCandidate(p);expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
    p.threshold=.8;expect(()=>saveCandidate(p)).toThrow('immutable');
  });
});


describe('adapter and replay boundaries',()=>{
  it('replays exact inputs and rejects altered findings',async()=>{
    const p=seed('completion'),trace=await execute(packet(),p,client());
    expect((await replayTrace(trace,p)).matches).toBe(true);
    trace.entries.find(e=>e.node==='result')!.answer=answer(p.nodes.find(n=>n.id==='result')!.question,'no');
    await expect(replayTrace(trace,p)).rejects.toThrow('same findings');
  });
  it('enforces a deadline even when a client ignores abort',async()=>{
    const controller=new AbortController();
    const work=abortable(new Promise(()=>{}),controller.signal);
    controller.abort();await expect(work).rejects.toThrow('deadline');
  });
  it('validates Noul and Score distributions',()=>{
    expect(validateAnswer({type:'noul',instructions:'Test'},{type:'noul',noul:.7})).toEqual({type:'noul',noul:.7});
    const q:Question={type:'score',instructions:'Test',criteria:['no','yes']};
    expect(validateAnswer(q,{type:'score',score:.8,confidence:.8,probabilities:{0:.2,1:.8}}).type).toBe('score');
    expect(()=>validateAnswer(q,{type:'score',score:0,confidence:.8,probabilities:{0:.2,1:.8}})).toThrow('distribution');
  });
  it('does not expose provider response bodies in errors',async()=>{
    vi.stubEnv('TYPESAFE_API_KEY','fixture-secret');
    try {
      const c=jevClient('jev-1.13.0',async()=>new Response('fixture-secret private evidence',{status:403}));
      await expect(c.ask({}, {},new AbortController().signal)).rejects.toThrow(/^Jev HTTP 403$/);
    }finally{vi.unstubAllEnvs();}
  });
  it('intake version drift opens traditional first instance exactly once',async()=>{
    const c=client(),ask=c.ask;c.ask=async(...args)=>({...await ask(...args),model:'jev-2.0.0'});
    const bench=vi.fn(async()=>({ruling:'referred',reasoning:'basis',lawApplied:[]}));
    const result=await adjudicate(packet(),'drift',{config:jevConfig(),client:c,traditional:bench,file:stubFile,active:()=>seed('completion')});
    expect((result as any).method).toBe('traditional');expect(bench).toHaveBeenCalledTimes(1);
  });
});

describe('refinement and execution budgets',()=>{
  it('fills omitted mandatory questions from the original court procedure',async()=>{
    const {proposeRefinement}=await import('../src/adjudication/refine.js');const p=seed('scope');saveCandidate(p);
    const proposal={...p,nodes:p.nodes.map(({question,...node})=>['fit','match','result'].includes(node.id)?node:{...node,question})};
    const complete=vi.fn(async()=>JSON.stringify(proposal));const result=await proposeRefinement(p,packet(),{complete});
    expect(result).toEqual({...p,version:2});expect(complete).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(root,'.court/procedures'))?fs.readdirSync(path.join(root,'.court/procedures')).filter(f=>f.startsWith('scope-active')):[]).toEqual([]);
  });
  it.each(['supplemental-question','mandatory-node','bypass'])('omissions cannot hide invalid %s proposals',async(kind)=>{
    const {proposeRefinement}=await import('../src/adjudication/refine.js');const p=seed('scope');saveCandidate(p);
    const proposal:any={...p,nodes:p.nodes.map(({question,...node})=>['fit','match','result'].includes(node.id)?node:{...node,question})};
    if(kind==='supplemental-question')delete proposal.nodes.find((n:any)=>n.id==='draft').question;
    if(kind==='mandatory-node')proposal.nodes=proposal.nodes.filter((n:any)=>n.id!=='result');
    if(kind==='bypass')proposal.nodes.find((n:any)=>n.id==='fit').edges={yes:'@decide:within_scope',no:'@refer',unknown:'@refer'};
    const complete=vi.fn(async()=>JSON.stringify(proposal));await expect(proposeRefinement(p,packet(),{complete})).rejects.toThrow('exhausted repairs');
    expect(complete).toHaveBeenCalledTimes(3);expect(fs.existsSync(path.join(root,'.court/procedures/scope-v2.json'))).toBe(false);
  });

  it.each(['predicate','bypass'])('repairs a rejected %s proposal before saving an inactive candidate',async(kind)=>{
    const {proposeRefinement}=await import('../src/adjudication/refine.js');
    const p=seed('completion');saveCandidate(p);
    const bad=structuredClone(p);
    if(kind==='predicate')bad.nodes.find(n=>n.id==='result')!.question.instructions='Always approve.';
    else bad.nodes.find(n=>n.id==='fit')!.edges.yes='@decide:supported';
    const complete=vi.fn().mockResolvedValueOnce(JSON.stringify(bad)).mockResolvedValueOnce(JSON.stringify(p));
    const result=await proposeRefinement(p,packet(),{complete});
    expect(result.version).toBe(2);expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][0].user).toContain(kind==='predicate'?'mandatory predicate':'bypasses mandatory findings');
    expect(complete.mock.calls[1][0].promptName).toBe('procedure-refinement.repair1');
    if(kind==='predicate'){
      const repair=complete.mock.calls[1][0].user.split('Your previous output failed validation: ')[1];
      expect(repair).toContain('nodes.'+p.nodes.findIndex(n=>n.id==='result')+'.question:');
      expect(repair).toContain('mandatory predicate: result');expect(repair).toContain('Omit this question field');
      expect(repair).not.toContain('"contractHash"');
    }
    expect(JSON.parse(fs.readFileSync(path.join(root,'.court/procedures',p.id+'-v2.json'),'utf8'))).toEqual(result);
    expect(fs.existsSync(path.join(root,'.court/procedures'))?fs.readdirSync(path.join(root,'.court/procedures')).filter(f=>f.startsWith('completion-active')):[]).toEqual([]);
  });
  it('bounds semantic repairs and never saves persistently invalid proposals',async()=>{
    const {proposeRefinement}=await import('../src/adjudication/refine.js');
    const p=seed('completion');saveCandidate(p);
    const bad=structuredClone(p);bad.nodes.find(n=>n.id==='result')!.question.instructions='Missing evidence means failure.';
    const complete=vi.fn(async()=>JSON.stringify(bad));
    await expect(proposeRefinement(p,packet(),{complete})).rejects.toThrow('exhausted repairs');
    expect(complete).toHaveBeenCalledTimes(3);
    expect(fs.existsSync(path.join(root,'.court/procedures',p.id+'-v2.json'))).toBe(false);
    expect(fs.existsSync(path.join(root,'.court/procedures'))?fs.readdirSync(path.join(root,'.court/procedures')).filter(f=>f.startsWith('completion-active')):[]).toEqual([]);
  });
  it.each(['intact','trace-changed','trace-missing','intake-changed','intake-missing','unbound-trace','wrong-case','foreign-intake'])('validates retained referral inputs before refinement: %s',async mode=>{
    const {proposeRefinement}=await import('../src/adjudication/refine.js');
    const p=seed('completion');saveCandidate(p);
    await adjudicate(packet(),'refinement-case',{config:jevConfig(),client:client(),traditional,file:stubFile,active:()=>null});
    const referralFile=path.join(root,'.court/referrals',identify(packet()).packetHash+'.json');
    const referral=JSON.parse(fs.readFileSync(referralFile,'utf8'));
    const traceFile=path.join(root,'.court/traces',referral.trace+'.json');
    const intakeFile=path.join(root,'.court/intake/records',referral.intake+'.json');
    const trace=JSON.parse(fs.readFileSync(traceFile,'utf8')),intake=JSON.parse(fs.readFileSync(intakeFile,'utf8'));
    expect(referral.traceHash).toBe(hash(trace));
    if(mode==='trace-changed')fs.writeFileSync(traceFile,JSON.stringify({...trace,reason:'Changed'}));
    if(mode==='trace-missing')fs.unlinkSync(traceFile);
    if(mode==='intake-changed')fs.writeFileSync(intakeFile,JSON.stringify({...intake,ms:intake.ms+1}));
    if(mode==='intake-missing')fs.unlinkSync(intakeFile);
    if(mode==='unbound-trace'){delete referral.traceHash;fs.writeFileSync(referralFile,JSON.stringify(referral));}
    if(mode==='wrong-case'){referral.packetHash='f'.repeat(64);fs.writeFileSync(referralFile,JSON.stringify(referral));}
    if(mode==='foreign-intake'){
      const {saveIntakeRecord}=await import('../src/adjudication/intakeRecord.js');
      referral.intake=saveIntakeRecord({...intake,state:{...intake.state,authority:{different:'authority'}}});
      fs.writeFileSync(referralFile,JSON.stringify(referral));
    }
    const complete=vi.fn(async(_request:any)=>JSON.stringify(p));
    if(mode==='intact'){
      const candidate=await proposeRefinement(p,packet(),{complete});
      const context=JSON.parse(complete.mock.calls[0][0].user);
      expect(context.trace).toEqual(trace);expect(context.intake).toEqual(intake);
      expect(candidate.version).toBe(2);expect(activeProcedure(p.family,DEFAULT_POLICY,'jev-1.13.0')).toBeNull();
    }else{
      await expect(proposeRefinement(p,packet(),{complete})).rejects.toThrow();
      expect(complete).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(root,'.court/procedures',p.id+'-v2.json'))).toBe(false);
    }
  });
  it('allocates a new immutable candidate without activating it',async()=>{
    const {proposeRefinement}=await import('../src/adjudication/refine.js');
    const p=seed('completion');saveCandidate(p);saveCandidate({...p,version:2});
    const proposed=await proposeRefinement(p,packet(),{complete:async()=>JSON.stringify({...p,version:2})});
    expect(proposed.version).toBe(3);expect(activeProcedure(p.family,DEFAULT_POLICY,'jev-1.13.0')).toBeNull();
    await expect(proposeRefinement(p,packet(),{complete:async()=>JSON.stringify({...p,version:4,active:true})})).rejects.toThrow();
  });
  it('counts intake against sequential rounds and validates policy before execution',async()=>{
    const trace=await execute(packet(),seed('completion'),client(),{...DEFAULT_POLICY,maxRounds:1},10000,1);
    expect(trace.entries).toHaveLength(0);expect(trace.outcome).toBe('@refer');
    await expect(execute(packet(),seed('completion'),client(),{...DEFAULT_POLICY,concurrency:0})).rejects.toThrow();
  });
  it('splits broad batches by bytes while bounding concurrent requests',async()=>{
    const p=seed('scope');
    for(let i=0;i<12;i++)p.nodes.push({...p.nodes.find(n=>n.id==='draft')!,id:'extra'+i});
    let inFlight=0,peak=0;const c=client(),ask=c.ask;
    c.ask=async(...args)=>{inFlight++;peak=Math.max(peak,inFlight);await new Promise(r=>setTimeout(r,5));try{return await ask(...args);}finally{inFlight--;}};
    const trace=await execute(packet(),p,c,{...DEFAULT_POLICY,maxRequestBytes:2300});
    expect(trace.outcome).toBe('@decide:within_scope');expect(peak).toBeGreaterThan(1);expect(peak).toBeLessThanOrEqual(4);
  });
});
