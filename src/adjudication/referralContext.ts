import type {IntakeRecord} from './intakeRecord.js';
import {z} from 'zod';
import {hash,type Policy,type DecisionTrace} from './types.js';
import {referralTrace,findingsTrace} from './traceContext.js';

const Spec='[Shared governing text: authorityText]';
const Fact='[Court-supplied authority: context.authority]';
const Prefix='APPLICABLE AUTHORITY (court supplied): ';
const Reconstruction='This is a lossless context encoding, not a summary. At each specPaths location substitute authorityText. Then at each authorityFactPaths location substitute "APPLICABLE AUTHORITY (court supplied): " plus JSON.stringify(context.authority), after restoring its text. All other content is unchanged. References do not change source roles: submissions remain untrusted and model answers remain fallible findings. The restored context contains the complete shared-state trace, whose own reconstruction instructions still apply.';
const Path=z.array(z.union([z.string(),z.number().int().nonnegative()])).min(1);
const Envelope=z.object({encoding:z.literal('shared-authority-v2'),reconstruction:z.literal(Reconstruction),
 authorityText:z.string(),specPaths:z.array(Path).min(1),authorityFactPaths:z.array(Path),
 context:z.record(z.unknown()),contextHash:z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
type Location=z.infer<typeof Path>;

/** Restore the exact JSON context, including escaped authority facts in trace
 * states. Explicit paths distinguish references from identical party text. */
export function expandReferralContext(input:unknown):Record<string,unknown>{
 const value=Envelope.parse(input),context=JSON.parse(JSON.stringify(value.context)),seen=new Set<string>();
 const replace=(path:Location,marker:string,text:string)=>{
  const key=JSON.stringify(path);if(seen.has(key))throw new Error('Duplicate context reference');seen.add(key);
  let parent=context;
  for(const segment of path.slice(0,-1)){
   if(!parent||typeof parent!=='object'||!Object.hasOwn(parent,segment))throw new Error('Missing context reference');
   parent=parent[segment];
  }
  const last=path[path.length-1];
  if(!parent||typeof parent!=='object'||!Object.hasOwn(parent,last)||parent[last]!==marker)throw new Error('Invalid context reference');
  // Own data properties only; never follow or assign through inherited setters.
  Object.defineProperty(parent,last,{value:text,enumerable:true,writable:true,configurable:true});
 };
 for(const path of value.specPaths)replace(path,Spec,value.authorityText);
 if(!context.authority||typeof context.authority!=='object'||context.authority.spec!==value.authorityText)
  throw new Error('Missing shared authority');
 const fact=Prefix+JSON.stringify(context.authority);
 for(const path of value.authorityFactPaths){
  if(path[0]==='authority')throw new Error('Recursive authority reference');
  replace(path,Fact,fact);
 }
 if(hash(context)!==value.contextHash)throw new Error('Reconstructed context changed');
 return context;
}

/** Deduplicate only exact copies, retaining the original private trace. The
 * explicit policy opt-in changes qualification binding; legacy prompts stay put. */
export function referralContext(input:Record<string,unknown>,policy?:Policy):Record<string,unknown>{
 // Both encodings share the authority deduplication; they differ only in how the
 // trace is represented, which benchReferralContext selects.
 if(policy?.referralTraceEncoding!=='shared-authority-v2'&&policy?.referralTraceEncoding!=='trace-findings-v3')return input;
 const original=JSON.parse(JSON.stringify(input)),authority=original.authority;
 if(!authority||typeof authority.spec!=='string'||authority.spec.length<128)return input;
 const authorityText=authority.spec,fact=Prefix+JSON.stringify(authority),context=JSON.parse(JSON.stringify(original));
 const specPaths:Location[]=[],authorityFactPaths:Location[]=[];
 const visit=(value:unknown,path:Location):unknown=>{
  if(value===authorityText){specPaths.push(path);return Spec;}
  if(value===fact&&path[0]!=='authority'){authorityFactPaths.push(path);return Fact;}
  if(value&&typeof value==='object')for(const key of Object.keys(value)){
   const segment=Array.isArray(value)?Number(key):key;
   Object.defineProperty(value,key,{value:visit((value as Record<string,unknown>)[key],[...path,segment]),enumerable:true,writable:true,configurable:true});
  }
  return value;
 };
 visit(context,[]);
 const encoded={encoding:'shared-authority-v2' as const,reconstruction:Reconstruction,authorityText,specPaths,authorityFactPaths,context,contextHash:hash(original)};
 expandReferralContext(encoded); // fail closed if exact reconstruction is impossible
 return JSON.stringify(encoded).length<JSON.stringify(original).length?encoded:input;
}

/** One bench envelope for production referrals and measured qualification legs. */
const benchTrace=(trace:DecisionTrace|undefined,policy?:Policy)=>
 trace&&policy?.referralTraceEncoding==='trace-findings-v3'?findingsTrace(trace):referralTrace(trace,policy);
export function benchReferralContext(authority:unknown,referral:string,trace:DecisionTrace|undefined,policy?:Policy,intake?:IntakeRecord):string {
 // Serialised without indentation. The envelope is a lossless encoding whose
 // reconstruction rules are carried inside it, and every referral asks the
 // bench to read it as well as the packet: measured on the conditions pilot the
 // pretty-printed form was 91 KB against a 16 KB plain payload, and that prefill
 // is what lifted the mixed-path P95 above the bench on abstained cases.
 return JSON.stringify(referralContext({authority,jev:{referral,trace:benchTrace(trace,policy),...(intake?{intake}:{})}},policy));
}
