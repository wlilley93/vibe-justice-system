import {z} from 'zod';
import {DecisionTraceSchema,hash,type DecisionTrace,type Policy} from './types.js';

const Reconstruction='Each entry.stateRef identifies its COMPLETE original state in states. Replace stateRef with state=states[stateRef] to reconstruct the original trace. No evidence is omitted. Recorded answers remain fallible model findings, not established facts.';
const Digest=z.string().regex(/^[a-f0-9]{64}$/);
const CompactSchema=z.object({
 encoding:z.literal('shared-state-v1'),reconstruction:z.literal(Reconstruction),
 states:z.record(Digest,z.unknown()),
 trace:DecisionTraceSchema.omit({entries:true}).extend({entries:z.array(
  DecisionTraceSchema.shape.entries.element.omit({state:true}).extend({stateRef:Digest}).strict(),
 )}).strict(),
}).strict();
export type SharedStateTrace=z.infer<typeof CompactSchema>;

/** A lossless representation for a reasoning bench's input, never a summary.
 * The original trace remains the authoritative private artifact. */
export function compactTrace(input:DecisionTrace):SharedStateTrace {
 const trace=DecisionTraceSchema.parse(input),states:Record<string,unknown>={};
 const entries=trace.entries.map(({state,...entry})=>{
  const stateRef=hash(state);states[stateRef]=state;return {...entry,stateRef};
 });
 return {encoding:'shared-state-v1',reconstruction:Reconstruction,states,trace:{...trace,entries}};
}

/** Deterministic audit decoder: reject missing, altered and unused state records. */
export function expandTrace(input:unknown):DecisionTrace {
 const value=CompactSchema.parse(input),used=new Set<string>();
 const entries=value.trace.entries.map(({stateRef,...entry})=>{
  if(!Object.hasOwn(value.states,stateRef)||hash(value.states[stateRef])!==stateRef)throw new Error('Invalid shared trace state');
  used.add(stateRef);return {...entry,state:value.states[stateRef]};
 });
 if(Object.keys(value.states).some(key=>!used.has(key)))throw new Error('Unused shared trace state');
 return DecisionTraceSchema.parse({...value.trace,entries});
}

/** Omission is deliberate: legacy policies retain their exact prompt and binding.
 * Opting in changes the Policy hash and therefore requires fresh qualification. */
export function referralTrace(trace:DecisionTrace|undefined,policy?:Policy){
 return trace&&policy?.referralTraceEncoding?compactTrace(trace):trace;
}

const FindingsReconstruction='Each entry records one question the procedure asked and the answer it gave, in order. The entry list is complete as to findings: every answer the procedure reached is present. The evidence-id and prior-finding blocks appended to a question when it was asked are omitted, because they restate entries in this same list. The original trace remains the authoritative private artifact and is not replaced by this projection.';
/** The bench-facing projection: the findings, without the bookkeeping fields a
 * reasoning bench does not read and without the appended context blocks that
 * duplicate the entry list. Measured on the conditions pilot the full trace
 * added 12.6 KB to a referral prompt against 7.6 KB for the traditional leg;
 * that prefill is paid on every abstention, which is what lifted the mixed-path
 * P95 above the bench. Deliberately omits nothing the bench cannot read from the
 * packet and this list. */
export type FindingsTrace={
 encoding:'trace-findings-v3';reconstruction:string;model:string;outcome:string;reason?:string;
 path:string[];rounds:number;elapsedMs:number;
 entries:Array<{node:string;round:number;active:boolean;question?:unknown;answer:unknown}>;
};
export function findingsTrace(input:DecisionTrace):FindingsTrace{
 const trace=DecisionTraceSchema.parse(input);
 const asked=(instructions:string)=>instructions.split('\nRelevant evidence IDs: ')[0]!;
 return {encoding:'trace-findings-v3',reconstruction:FindingsReconstruction,model:trace.model,outcome:trace.outcome,
  ...(trace.reason?{reason:trace.reason}:{}),path:trace.path,rounds:trace.rounds,elapsedMs:trace.elapsedMs,
  entries:trace.entries.map(entry=>({node:entry.node,round:entry.round,active:entry.active,answer:entry.answer,
   ...(entry.question?{question:{...entry.question,instructions:asked(entry.question.instructions)}}:{})}))};
}
