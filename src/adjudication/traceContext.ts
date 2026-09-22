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
 return trace&&policy?.referralTraceEncoding==='shared-state-v1'?compactTrace(trace):trace;
}
