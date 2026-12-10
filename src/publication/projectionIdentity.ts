import crypto from 'node:crypto';
import {z} from 'zod';

const Label=z.string().regex(/^vjs-private-key:[a-f0-9]{64}$/);
const Key=z.string().min(1);
/** Private artifact: original keys must never be included in public metadata. */
export const ProjectionIdentitySchema=z.object({version:z.literal(1),entries:z.array(z.object({original:Key,label:Label}).strict())}).strict();
export type ProjectionIdentity=z.infer<typeof ProjectionIdentitySchema>;

/** Establish a total bijection over distinct source keys and projected labels.
 * Repeated keys in a citator are legitimate historical/superseding records, not
 * additional identities. Neither case folding nor Unicode normalization is used. */
export function validateProjectionIdentity(sourceKeys:readonly string[],publicLabels:readonly string[],input:unknown):ProjectionIdentity{
 const identity=ProjectionIdentitySchema.parse(input),source=new Set(sourceKeys.map(k=>Key.parse(k))),published=new Set(publicLabels.map(k=>Label.parse(k)));
 const originals=new Set<string>(),labels=new Set<string>();
 for(const entry of identity.entries){
  if(originals.has(entry.original)||labels.has(entry.label))throw new Error('Projection identity is not injective');
  if(!source.has(entry.original))throw new Error('Projection key has no original record');
  if(source.has(entry.label))throw new Error('Projection label collides with an original key');
  originals.add(entry.original);labels.add(entry.label);
 }
 if(originals.size!==source.size)throw new Error('Projection omits an original exact key');
 for(const label of published)if(!labels.has(label))throw new Error('Public projection label has no preimage');
 if(labels.size!==published.size)throw new Error('Projection identity contains an unpublished label');
 return identity;
}

/** Labels are random, not unsalted hashes that expose guessable private keys.
 * Produces a plan only: no record is moved, rewritten, filed or made public. */
export function createProjectionIdentity(sourceKeys:readonly string[]):ProjectionIdentity{
 const keys=[...new Set(sourceKeys.map(k=>Key.parse(k)))],used=new Set(keys);
 const entries=keys.map(original=>{
  let label:string;do{label='vjs-private-key:'+crypto.randomBytes(32).toString('hex');}while(used.has(label));
  used.add(label);return {original,label};
 });
 return validateProjectionIdentity(keys,entries.map(e=>e.label),{version:1,entries});
}

/** The caller must supply the private map and authoritative source inventory.
 * Validate the complete public domain before resolving even a single lookup. */
export function projectionKeyResolver(sourceKeys:readonly string[],publicLabels:readonly string[],input:unknown){
 const identity=validateProjectionIdentity(sourceKeys,publicLabels,input);
 const forward=new Map(identity.entries.map(e=>[e.original,e.label])),reverse=new Map(identity.entries.map(e=>[e.label,e.original]));
 return {
  publicKey(original:string):string|null{return forward.get(original)??null;},
  originalKey(label:string):string|null{return reverse.get(label)??null;},
  resolve(query:string):string|null{return forward.get(query)??(reverse.has(query)?query:null);},
 };
}
