import crypto from 'node:crypto';
import {parseIndex,parseJudgment} from '../court/store.js';
import {projectionKeyResolver,type ProjectionIdentity} from './projectionIdentity.js';
import {validateProjectedCourt,type ProjectionCourt} from './projectionCourt.js';

/** Text documents acquired from the trusted original snapshot, not live files. */
export type CourtDocuments=Readonly<Record<string,string>>;
const required=(documents:CourtDocuments,name:string)=>{
 if(!Object.hasOwn(documents,name))throw new Error('Missing court source document');return documents[name];
};
export function courtFromDocuments(documents:CourtDocuments):ProjectionCourt{
 const index=required(documents,'.justice/INDEX.md'),rows=parseIndex(index);
 // The live parser tolerates prose; migration must not silently drop malformed
 // citation rows and thereby shrink the original exact-key domain.
 for(const line of index.split('\n'))if(/^\|\s*\[/.test(line)&&parseIndex(line).length!==1)throw new Error('Malformed source citation row');
 const referenced=new Set<string>();
 const rulings=rows.map(row=>{
  if(!/^judgments\/(first-instance|appeals-court|supreme-court)\/[^/\\]+\.md$/.test(row.file))throw new Error('Unsafe judgment locator');
  const name='.justice/'+row.file;if(referenced.has(name))throw new Error('Duplicate judgment locator');referenced.add(name);
  const text=required(documents,name),judgment=parseJudgment(text,row.file);
  if(!judgment||judgment.citation!==row.citation||judgment.court!==row.court||judgment.questionKey!==row.questionKey)throw new Error('Citator and judgment disagree');
  const front=text.match(/^---\n([\s\S]*?)\n---/)!;
  for(const field of ['citation','court','questionKey','caseId','date','status']){
   if(front[1].split('\n').filter(l=>l.startsWith(field+':')).length!==1)throw new Error('Ambiguous judgment metadata');
  }
  const payload=front[1].split('\n').filter(l=>l.startsWith('payload:'));
  if(payload.length>1)throw new Error('Ambiguous judgment payload');
  if(payload.length){
   const expected=['Question','Facts','Ruling','Reasoning'].map((h,i)=>'## '+h+'\n'+[judgment.question,judgment.facts,judgment.ruling,judgment.reasoning][i]).join('\n\n')+'\n\n## Law applied\n'+judgment.lawApplied!.map(l=>'- '+l).join('\n');
   if(text.slice(front[0].length).trim()!==expected.trim())throw new Error('Visible judgment and decoded payload disagree');
  }
  return judgment;
 });
 for(const name of Object.keys(documents))if(name.startsWith('.justice/judgments/')&&name.endsWith('.md')&&!referenced.has(name))throw new Error('Unindexed source judgment');
 const book=JSON.parse(required(documents,'.justice/book.json'));if(!Array.isArray(book))throw new Error('Invalid authority book');
 return {rulings,book,genesisDigest:'sha256:'+crypto.createHash('sha256').update(required(documents,'law/genesis.md')).digest('hex')};
}

/** Build an isolated key-only candidate. Original documents are never modified.
 * This does not redact evidence/identifiers elsewhere, install aliases, or grant
 * publication authority; those checks must precede any live migration. */
export function projectCourtDocumentKeys(source:CourtDocuments,identity:ProjectionIdentity):Record<string,string>{
 const before=courtFromDocuments(source),labels=identity.entries.map(e=>e.label);
 const resolver=projectionKeyResolver(before.rulings.map(r=>r.questionKey),labels,identity);
 const candidate={...source};
 candidate['.justice/INDEX.md']=source['.justice/INDEX.md'].split('\n').map(line=>{
  const row=parseIndex(line)[0];if(!row)return line;
  const columns=line.split('|');columns[3]=' '+resolver.publicKey(row.questionKey)+' ';return columns.join('|');
 }).join('\n');
 for(const row of before.rulings){
  const name='.justice/'+row.file,text=source[name],end=text.indexOf('\n---',4);
  candidate[name]=text.slice(0,end).replace(/^questionKey:.*$/m,'questionKey: "'+resolver.publicKey(row.questionKey)+'"')+text.slice(end);
 }
 validateProjectedCourt(before,courtFromDocuments(candidate),identity);
 return candidate;
}
