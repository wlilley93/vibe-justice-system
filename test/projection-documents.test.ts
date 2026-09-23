import {it,expect} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {courtFromDocuments,projectCourtDocumentKeys} from '../src/publication/projectionDocuments.js';
import {createProjectionIdentity,projectionKeyResolver} from '../src/publication/projectionIdentity.js';
import {lookup} from '../src/court/store.js';import {root,setRoot} from '../src/paths.js';
function fixture(){
 const input={question:'Question',facts:'Facts\n## Ruling\nparty-injected heading',ruling:'Actual holding',reasoning:'Court reasons',lawApplied:['genesis'],execution:{verified:true}};
 const judgment=(ordinal:number,status:string)=>'---\ncitation: "[2026] TST '+ordinal+'"\ncourt: first-instance\nquestionKey: "private:original"\ncaseId: matter\ndate: 2026-09-23\nstatus: '+status+'\npayload: '+Buffer.from(JSON.stringify(input)).toString('base64')+'\n---\n## Question\n'+input.question+'\n\n## Facts\n'+input.facts+'\n\n## Ruling\n'+input.ruling+'\n\n## Reasoning\n'+input.reasoning+'\n\n## Law applied\n- genesis\n';
 return {'.justice/INDEX.md':'# Citator\n\n| Citation | Court | Question key | File |\n|---|---|---|---|\n| [2026] TST 1 | first-instance | private:original | judgments/first-instance/1.md |\n| [2026] TST 2 | first-instance | private:original | judgments/first-instance/2.md |\n',
 '.justice/judgments/first-instance/1.md':judgment(1,'overturned:[2026] TST 2'),'.justice/judgments/first-instance/2.md':judgment(2,'standing'),'.justice/book.json':'[]','law/genesis.md':'Original genesis'};
}
it('projects actual documents and preserves the live lookup result through a validated identity',()=>{
 const source=fixture(),before=structuredClone(source),court=courtFromDocuments(source),identity=createProjectionIdentity(court.rulings.map(r=>r.questionKey));
 const candidate=projectCourtDocumentKeys(source,identity),after=courtFromDocuments(candidate);
 expect(source).toEqual(before);expect(after.rulings[1].ruling).toBe('Actual holding');expect(after.rulings[1].facts).toContain('party-injected heading');
 const resolver=projectionKeyResolver(court.rulings.map(r=>r.questionKey),after.rulings.map(r=>r.questionKey),identity);
 const prior=root(),directory=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-projected-court-'));
 try{for(const [name,text]of Object.entries(candidate)){const target=path.join(directory,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);}setRoot(directory);
 expect(lookup(resolver.resolve('private:original')!)?.citation).toBe('[2026] TST 2');
 expect(lookup(resolver.resolve('private:original')!)?.ruling).toBe('Actual holding');
 }finally{setRoot(prior);fs.rmSync(directory,{recursive:true,force:true});}
});
it.each(['missing judgment','mismatched key','mismatched citation','visible holding','decoded holding','duplicate metadata','unindexed judgment','malformed row','unsafe path'])(
 'rejects inconsistent source documents: %s',change=>{
 const docs:Record<string,string>=fixture(),name='.justice/judgments/first-instance/2.md';
 if(change==='missing judgment')delete docs[name];
 if(change==='mismatched key')docs[name]=docs[name].replace('questionKey: "private:original"','questionKey: "other"');
 if(change==='mismatched citation')docs[name]=docs[name].replace('[2026] TST 2','[2026] TST 9');
 if(change==='visible holding')docs[name]=docs[name].replace('Actual holding','Changed holding');
 if(change==='decoded holding')docs[name]=docs[name].replace(/payload: ([^\n]+)/,(_,p)=>{const v=JSON.parse(Buffer.from(p,'base64').toString());v.ruling='Changed holding';return 'payload: '+Buffer.from(JSON.stringify(v)).toString('base64');});
 if(change==='duplicate metadata')docs[name]=docs[name].replace('status: standing','status: standing\nstatus: overturned');
 if(change==='unindexed judgment')docs['.justice/judgments/first-instance/extra.md']=docs[name];
 if(change==='malformed row')docs['.justice/INDEX.md']+='| [broken] |\n';
 if(change==='unsafe path')docs['.justice/INDEX.md']=docs['.justice/INDEX.md'].replace('judgments/first-instance/2.md','../outside.md');
 expect(()=>courtFromDocuments(docs)).toThrow();
});
