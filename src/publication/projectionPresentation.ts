import crypto from 'node:crypto';
import {z} from 'zod';
import {hash} from '../adjudication/types.js';
import {ProjectionIdentitySchema,type ProjectionIdentity} from './projectionIdentity.js';
const Digest=z.string().regex(/^[a-f0-9]{64}$/);
export const PresentationSchema=z.object({version:z.literal(1),registerDigest:Digest,terms:z.array(z.object({original:z.string().min(1),label:z.string().regex(/^vjs-private-id-[a-f0-9]{64}$/)}).strict())}).strict();
export type Presentation=z.infer<typeof PresentationSchema>;
export interface PresentationContext {plan:Presentation;registeredHashes:readonly string[]}
const termHash=(text:string)=>crypto.createHash('sha256').update(text.toLowerCase()).digest('hex');
function register(hashes:readonly string[]){const values=[...new Set(hashes.map(h=>Digest.parse(h)))].sort();if(!values.length)throw new Error('Empty privacy register');return values;}
export function validatePresentation(input:unknown,hashes:readonly string[]):Presentation{
 const plan=PresentationSchema.parse(input),known=register(hashes);
 if(plan.registerDigest!==hash(known))throw new Error('Privacy register changed');
 const originals=new Set<string>(),labels=new Set<string>();
 for(const term of plan.terms){
  if(!known.includes(termHash(term.original)))throw new Error('Unregistered presentation substitution');
  if(originals.has(term.original)||labels.has(term.label))throw new Error('Ambiguous presentation substitution');
  originals.add(term.original);labels.add(term.label);
 }
 for(const label of labels)for(const original of originals)if(label.includes(original))throw new Error('Presentation label contains an original identifier');
 return plan;
}
export function createPresentation(originals:readonly string[],hashes:readonly string[]):Presentation{
 return validatePresentation({version:1,registerDigest:hash(register(hashes)),terms:[...new Set(originals)].map(original=>({original,label:'vjs-private-id-'+crypto.randomBytes(32).toString('hex')}))},hashes);
}
/** One-pass literal replacement: inserted labels are never transformed again. */
function substitute(text:string,pairs:readonly (readonly [string,string])[]):string{
 const sorted=[...pairs].sort((a,b)=>b[0].length-a[0].length);let result='',offset=0;
 while(offset<text.length){let position=-1,pair:readonly[string,string]|undefined;
  for(const p of sorted){const found=text.indexOf(p[0],offset);if(found>=0&&(position<0||found<position)){position=found;pair=p;}}
  if(!pair)return result+text.slice(offset);result+=text.slice(offset,position)+pair[1];offset=position+pair[0].length;
 }return result;
}
export function presentationTransform(identity:ProjectionIdentity,context:PresentationContext){
 const keys=ProjectionIdentitySchema.parse(identity),plan=validatePresentation(context.plan,context.registeredHashes);
 const pairs:readonly (readonly [string,string])[]=[...keys.entries.map(e=>[e.original,e.label] as const),...plan.terms.map(e=>[e.original,e.label] as const)];
 if(new Set(pairs.map(p=>p[0])).size!==pairs.length)throw new Error('Overlapping key and term identity');
 const forward=(s:string)=>substitute(s,pairs),reverse=(s:string)=>substitute(s,pairs.map(([a,b])=>[b,a] as const));
 return {forward,reverse,assertReversible(text:string){
  if(pairs.some(([,label])=>text.includes(label)))throw new Error('Source already contains a projection label');
  if(reverse(forward(text))!==text)throw new Error('Non-reversible presentation substitution');
 }};
}
