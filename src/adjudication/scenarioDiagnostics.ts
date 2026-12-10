import crypto from 'node:crypto';
import {R} from '../paths.js';
import {atomicJson} from '../court/transaction.js';
import {hash,type Procedure,type Policy,type Question} from './types.js';
import {type DecisionClient,isPinnedModel} from './jev.js';
import {scenarioDiagnostics} from './scenarioCorpus.js';
import {evaluateDecision} from './evaluation.js';
import {validateProcedure,CONTRACTS} from './procedures.js';
import {binding} from './engine.js';

export interface DiagnosticCall {
 state:unknown;questions:Record<string,Question>;status:'completed'|'failed';
 response?:Awaited<ReturnType<DecisionClient['ask']>>;
}
export interface ScenarioDiagnosticRow {
 baseId:string;packetHash:string;expected:string;actual:string;
 reason:string;trace?:Awaited<ReturnType<typeof evaluateDecision>>['trace'];calls:DiagnosticCall[];
}
export interface ScenarioDiagnosticReport {
 kind:'development-diagnostic';version:1;evaluator:'family-scenarios-v1';
 procedureHash:string;binding:string;model:string;startedAt:string;completedAt:string;
 rows:ScenarioDiagnosticRow[];
 summary:{renderings:number;semanticBases:number;basesWithBindingErrors:number;variantDisagreements:number;providerFailures:number};
}

/** Development evidence only: no filing, activation, qualification statistics or
 * latency comparison. Caller persists rows as they finish; errors in persistence
 * propagate instead of silently declaring a complete diagnostic. */
export async function diagnoseScenarios(input:Procedure,client:DecisionClient,policy:Policy,
 onRow?:(row:ScenarioDiagnosticRow)=>Promise<void>|void):Promise<ScenarioDiagnosticReport>{
 const p=validateProcedure(input);
 if(!isPinnedModel(client.model))throw new Error('Diagnostic requires a pinned Jev model');
 const startedAt=new Date().toISOString(),pHash=hash(p),b=binding(p,policy,client.model);
 const rows:ScenarioDiagnosticRow[]=[];
 for(const test of scenarioDiagnostics(p.family)){
  const calls:DiagnosticCall[]=[];
  const recorded:DecisionClient={model:client.model,async ask(state,questions,signal){
   const call:DiagnosticCall={state:structuredClone(state),questions:structuredClone(questions),status:'failed'};calls.push(call);
   // Do not persist thrown provider messages: they may contain credentials.
   const response=await client.ask(state,questions,signal);
   call.status='completed';call.response=structuredClone(response);return response;
  }};
  const result=await evaluateDecision(test,p,recorded,policy);
  if(binding(p,policy,client.model)!==b||hash(p)!==pHash)throw new Error('Diagnostic inputs changed');
  const row={baseId:test.baseId,packetHash:hash(test.packet),expected:test.expected,actual:result.actual,reason:result.reason,trace:result.trace,calls};
  await onRow?.(row);rows.push(row);
 }
 const groups=new Map<string,ScenarioDiagnosticRow[]>();
 for(const row of rows)groups.set(row.baseId,[...(groups.get(row.baseId)??[]),row]);
 const bindingOutcomes:readonly string[]=CONTRACTS[p.family].outcomes;
 return {kind:'development-diagnostic',version:1,evaluator:'family-scenarios-v1',procedureHash:pHash,binding:b,model:client.model,startedAt,completedAt:new Date().toISOString(),rows,
  summary:{renderings:rows.length,semanticBases:groups.size,
   basesWithBindingErrors:[...groups.values()].filter(rs=>rs.some(r=>bindingOutcomes.includes(r.actual)&&r.actual!==r.expected)).length,
   variantDisagreements:[...groups.values()].filter(rs=>new Set(rs.map(r=>r.actual)).size>1).length,
   providerFailures:rows.reduce((n,r)=>n+r.calls.filter(c=>c.status==='failed').length,0)}};
}

/** Call under the jurisdiction lock. Reserve every scheduled base before sending
 * anything to a provider, so interruption cannot hide development exposure. */
export async function runScenarioDiagnostics(input:Procedure,client:DecisionClient,policy:Policy){
 const p=validateProcedure(input);
 if(!isPinnedModel(client.model))throw new Error('Diagnostic requires a pinned Jev model');
 const file=R('.court','evaluations','diagnostics',crypto.randomUUID()+'.json');
 const rows:unknown[]=scenarioDiagnostics(p.family).map(t=>({baseId:t.baseId,packetHash:hash(t.packet),status:'scheduled'}));
 const checkpoint={kind:'development-diagnostic',version:1,evaluator:'family-scenarios-v1',status:'pending',procedureHash:hash(p),binding:binding(p,policy,client.model),model:client.model,startedAt:new Date().toISOString(),rows};
 atomicJson(file,checkpoint);
 let index=0;
 const report=await diagnoseScenarios(p,client,policy,row=>{
  rows[index++]={...row,status:'completed'};atomicJson(file,checkpoint);
 });
 atomicJson(file,{...report,status:'completed'});
 return {report:file,summary:report.summary};
}
