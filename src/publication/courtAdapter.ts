import fs from 'node:fs';
import path from 'node:path';
import {execa} from 'execa';
import {z} from 'zod';
import {root,R} from '../paths.js';
import {withLock} from '../lock.js';
import {recoverFilings} from '../court/transaction.js';
import {readIndex,readJudgment} from '../court/store.js';
import {readBook,renderBook} from '../kernel/book.js';
import {canonical,digestOf,UpdateSchema,type Update} from './permit.js';
import type {PublicationCourt} from './receipts.js';
import {verifyPublicationAuthority} from './authority.js';

const citation=z.object({year:z.number().int().positive(),ordinal:z.number().int().positive()}).strict();
const text=z.string().refine(s=>!s.includes('/-')&&!s.includes('-/')&&!/[\r\n]/.test(s));
// Before replay, refuse ledger material that could become executable Lean through
// generated identifiers/comments. String-valued rules are quoted by renderBook.
const entry=z.object({
 year:citation.shape.year,ordinal:citation.shape.ordinal,slug:z.string().regex(/^[a-z][A-Za-z0-9]*$/),
 kind:z.enum(['charter','statute','ruling','note']),
 rule:z.union([z.object({type:z.literal('free')}).strict(),z.object({type:z.enum(['pathForbidden','recordRequired']),scope:z.string()}).strict()]),
 entrenched:z.boolean(),supersedes:z.array(citation).nullable(),
 authority:z.union([z.object({type:z.literal('sovereign')}).strict(),z.object({type:z.literal('derived'),parent:citation}).strict()]),
 title:text,summary:text,vectors:z.object({deny:z.object({pathsChanged:z.array(z.string()),recordsAdded:z.number().int().nonnegative()}),allow:z.object({pathsChanged:z.array(z.string()),recordsAdded:z.number().int().nonnegative()})}).optional(),
}).strict();
export const publicationQuestionKey=(update:Update)=>'publication:'+digestOf(UpdateSchema.parse(update));

/** expectedRoot is installed service configuration, never a request parameter.
 * The jurisdiction, Lake config, dependency and this executable must be protected
 * from candidate writes. This verifies an existing typed ruling, not its merits. */
export function protectedCourtAdapter(expectedRoot:string,authorityDigest?:string):PublicationCourt {
 if(!path.isAbsolute(expectedRoot))throw new Error('Protected absolute jurisdiction required');
 return {async withVerifiedFiling(update,consume){
  if(root()!==path.resolve(expectedRoot))throw new Error('Unexpected receipt jurisdiction');
  return withLock('publication-receipt',async()=>{
   recoverFilings();
   const filing=await verifyPublicationFilingUnderLock(update,authorityDigest);
   if(filing.decision!=='permit')throw new Error('Publication denied by standing ruling');
   return consume({...filing,decision:'permit',status:'standing'});
  });
 }};
}

/** Internal service operation. Caller must already hold the jurisdiction lock.
 * Used during filing so verification cannot recursively reacquire that lock. */
export async function verifyPublicationFilingUnderLock(update:Update,authorityDigest?:string){
   const authority=verifyPublicationAuthority(update,authorityDigest);
   const parsed=UpdateSchema.parse(update),key=publicationQuestionKey(parsed);
   const rows=readIndex().filter(r=>r.questionKey===key);
   const candidates=rows.map(row=>{
    if(!/^judgments\/(first-instance|appeals-court|supreme-court)\/[a-zA-Z0-9-]+\.md$/.test(row.file)||!row.file.startsWith(`judgments/${row.court}/`))throw new Error('Unexpected judgment location');
    const file=R('.justice',row.file);
    if(fs.realpathSync(file)!==path.join(fs.realpathSync(root()),'.justice',row.file))throw new Error('Symlinked court record');
    const judgment=readJudgment(row.file);
    if(!judgment||judgment.citation!==row.citation||judgment.questionKey!==key||judgment.court!==row.court)throw new Error('Citator and judgment disagree');
    return judgment;
   }).filter(r=>r.status==='standing');
   if(candidates.length!==1)throw new Error('One standing publication ruling required');
   const ruling=candidates[0];
   const decision=z.object({update:UpdateSchema,decision:z.enum(['permit','deny'])}).strict().parse(ruling.execution?.publication);
   if(canonical(decision.update)!==canonical(parsed))throw new Error('Publication ruling binds another update');
   const match=ruling.citation.match(/^\[(\d+)\] [A-Z][A-Z0-9]* (\d+)$/);
   if(!match)throw new Error('Malformed court citation');
   const year=Number(match[1]),ordinal=Number(match[2]);
   const book=z.array(entry).parse(readBook());
   const records=book.filter(e=>e.year===year&&e.ordinal===ordinal);
   if(records.length!==1||records[0].kind!=='ruling'||book.some(e=>(e.supersedes ?? []).some(c=>c.year===year&&c.ordinal===ordinal)))throw new Error('Ruling absent or superseded in book');
   const source=fs.readFileSync(R('lean','Vjs','Book.lean'),'utf8');
   if(source!==renderBook(book))throw new Error('Book proof source does not match ledger');
   const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')&&!k.startsWith('LEAN_')&&!k.startsWith('LAKE_')));
   for(const args of [['build','Vjs'],['env','leanchecker','Vjs']]){
    const result=await execa('lake',args,{cwd:R('lean'),env,extendEnv:false,timeout:120000,reject:false});
    if(result.exitCode!==0)throw new Error('Court proof replay failed');
   }
   const proof=fs.readFileSync(R('lean','.lake','build','lib','lean','Vjs','Book.olean'));
   return {update:parsed,decision:decision.decision,status:'standing',citation:ruling.citation,
    authorityDigest:digestOf(authority),
    recordDigest:digestOf({ruling,book,authority,index:fs.readFileSync(R('.justice','INDEX.md'),'utf8')}),
    proofDigest:digestOf({source,proof:proof.toString('base64')})};
}
