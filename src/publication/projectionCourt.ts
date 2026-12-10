import {isDeepStrictEqual} from 'node:util';
import type {Ruling} from '../court/store.js';
import type {BookEntry} from '../kernel/book.js';
import {projectionKeyResolver,ProjectionIdentitySchema} from './projectionIdentity.js';
import {presentationTransform,type PresentationContext} from './projectionPresentation.js';

export interface ProjectionCourt {
 /** Citator order is significant: exact lookup searches newest entries first. */
 rulings:Ruling[];
 book:BookEntry[];
 genesisDigest:string;
}

/** Compare decoded court records, not just visible document text. This validates
 * an exact-key/file representation change. A registered reversible presentation
 * plan may also relabel case IDs and non-entrenched book titles/summaries.
 * Callers must separately validate source custody, document consistency and Lean. */
export function validateProjectedCourt(source:ProjectionCourt,projected:ProjectionCourt,identity:unknown,presentation?:PresentationContext):void{
 if(!source.genesisDigest||source.genesisDigest!==projected.genesisDigest)throw new Error('Projection changes genesis');
 const resolver=projectionKeyResolver(source.rulings.map(r=>r.questionKey),projected.rulings.map(r=>r.questionKey),identity);
 if(source.rulings.length!==projected.rulings.length)throw new Error('Projection changes court record count');
 const transform=presentation?presentationTransform(ProjectionIdentitySchema.parse(identity),presentation):undefined;
 const citations=new Set<string>(),files=new Set<string>();
 for(let i=0;i<source.rulings.length;i++){
  const before=source.rulings[i],after=projected.rulings[i];
  if(!before.citation||citations.has(before.citation))throw new Error('Ambiguous source citation');
  citations.add(before.citation);
  if(!after.file||files.has(after.file))throw new Error('Ambiguous projected judgment file');files.add(after.file);
  if(after.questionKey!==resolver.publicKey(before.questionKey))throw new Error('Projection reassigns question identity');
  // Allow only the identity label and physical file locator to differ. Includes
  // status, rank, holdings, reasons, authority citations and execution evidence.
  const {questionKey:bk,file:bf,...original}=before;
  const {questionKey:ak,file:af,...candidate}=after;
  if(transform){transform.assertReversible(original.caseId);candidate.caseId=transform.reverse(candidate.caseId);}
  if(!isDeepStrictEqual(original,candidate))throw new Error('Projection changes a court record');
 }
 // Preserve the complete book, including entrenched entries, derivation,
 // supersession, operative rules, vectors and metadata. No implicit exemptions.
 const restoredBook=structuredClone(projected.book);
 if(transform)for(let i=0;i<source.book.length;i++){
  const original=source.book[i],candidate=restoredBook[i];
  if(!candidate||original.entrenched)continue;
  for(const field of ['title','summary'] as const){transform.assertReversible(original[field]);candidate[field]=transform.reverse(candidate[field]);}
 }
 if(!isDeepStrictEqual(source.book,restoredBook))throw new Error('Projection changes the authority book');
 const standing=(records:Ruling[],key:string)=>[...records].reverse().find(r=>r.questionKey===key&&r.status.startsWith('standing'))?.citation??null;
 for(const key of new Set(source.rulings.map(r=>r.questionKey))){
  if(standing(source.rulings,key)!==standing(projected.rulings,resolver.resolve(key)!))throw new Error('Projection changes exact precedent');
 }
}
