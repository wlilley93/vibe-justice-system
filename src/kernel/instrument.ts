// Instrument enactment: law that is not a ruling. Statutes and notes are how the
// estate legislates about itself, so the court's own record never needs a docket
// of self-directed rulings (Matter-First Act). Legality is not asserted here: a
// lawful entry is one whose Lean book still proves `book_lawful`, and the kernel
// rolls the enactment back when the build fails.
import {z} from 'zod';
import {readBook,nextOrdinal,type BookEntry} from './book.js';
import {enact,type EnactResult} from './enact.js';

/** Rank is the kernel's: who may authorise whom, and who may supersede whom. */
export const RANK:{[kind in BookEntry['kind']]:number}={charter:3,statute:2,ruling:1,note:0};
const citation=z.object({year:z.number().int().positive(),ordinal:z.number().int().positive()}).strict();
const Vec=z.object({pathsChanged:z.array(z.string()),recordsAdded:z.number().int().nonnegative()}).strict();
export const InstrumentInputSchema=z.object({
  kind:z.enum(['statute','note']),
  slug:z.string().regex(/^[a-z][A-Za-z0-9]*$/).optional(),
  title:z.string().min(1),summary:z.string().min(1),
  rule:z.union([z.object({type:z.literal('free')}).strict(),
    z.object({type:z.enum(['pathForbidden','recordRequired']),scope:z.string().min(1)}).strict()]),
  entrenched:z.boolean().default(false),
  supersedes:z.array(citation).default([]),
  vectors:z.object({deny:Vec,allow:Vec}).strict().optional(),
}).strict();
export type InstrumentInput=z.infer<typeof InstrumentInputSchema>;

/** Pure validation and allocation. The kernel remains the authority on legality;
 * this refuses the failures a drafting error should hear about plainly. */
export function prepareInstrument(input:unknown,entries:BookEntry[]=readBook()):BookEntry {
  const v=InstrumentInputSchema.parse(input);
  if(v.rule.type!=='free'&&!v.vectors)throw new Error('Unfalsifiable law refused: an operative rule requires deny and allow vectors');
  if(v.rule.type==='free'&&v.vectors)throw new Error('Vectors belong only to operative rules');
  const seen=new Set<string>();
  for(const c of v.supersedes){
    const id=c.year+':'+c.ordinal;
    if(seen.has(id))throw new Error('Duplicate supersession target: '+id);
    seen.add(id);
    const target=entries.find(e=>e.year===c.year&&e.ordinal===c.ordinal);
    if(!target)throw new Error('Supersession target absent from the book: '+id);
    if(target.entrenched)throw new Error('Entrenched law is immune: cannot supersede '+id);
    if(RANK[target.kind]>RANK[v.kind])throw new Error('Supersession must not lower rank: '+id+' is a '+target.kind+' and this is a '+v.kind);
  }
  const year=new Date().getFullYear(),ordinal=nextOrdinal(entries);
  return {year,ordinal,slug:v.slug??('instrument'+year+'N'+ordinal),kind:v.kind,rule:v.rule,
    entrenched:v.entrenched,supersedes:v.supersedes,authority:{type:'derived',parent:{year:2026,ordinal:1}},
    ...(v.vectors?{vectors:v.vectors}:{}),title:v.title,summary:v.summary};
}

/** Enact through the kernel. A failed proof rolls the book back and reports. */
export async function enactInstrument(input:unknown):Promise<EnactResult>{
  const entry=prepareInstrument(input);
  const result=await enact(entry);
  if(!result.ok)throw Object.assign(new Error('Instrument enactment failed: '+(result.diagnostics??'unknown')),{code:4});
  return result;
}
