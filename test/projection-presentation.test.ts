import {it,expect} from 'vitest';import crypto from 'node:crypto';
import {createPresentation,validatePresentation,presentationTransform} from '../src/publication/projectionPresentation.js';
import {createProjectionIdentity} from '../src/publication/projectionIdentity.js';
import {projectCourtPresentation,courtFromDocuments} from '../src/publication/projectionDocuments.js';
import {projectionDocumentsFixture} from './helpers/projection.js';
const digest=(s:string)=>crypto.createHash('sha256').update(s.toLowerCase()).digest('hex');
function fixture(){
 const source:Record<string,string>=projectionDocumentsFixture();
 for(const key of Object.keys(source))source[key]=source[key].replaceAll('caseId: matter','caseId: ConfidentialMatter');
 source['.justice/book.json']=JSON.stringify([{year:2026,ordinal:1,slug:'rule',kind:'ruling',rule:{type:'free'},entrenched:false,supersedes:null,authority:{type:'derived',parent:{year:2026,ordinal:0}},title:'Ruling on private:original',summary:'Filed from ConfidentialMatter'}]);
 source['example.md']='Use private:original for ConfidentialMatter';
 const identity=createProjectionIdentity(courtFromDocuments(source).rulings.map(r=>r.questionKey)),registeredHashes=[digest('ConfidentialMatter')];
 const presentation={plan:createPresentation(['ConfidentialMatter'],registeredHashes),registeredHashes};return {source,identity,presentation};
}
it('relabels registered metadata reversibly while carrying holdings and authority unchanged',()=>{
 const f=fixture(),candidate=projectCourtPresentation(f.source,f.identity,f.presentation),before=courtFromDocuments(f.source),after=courtFromDocuments(candidate);
 expect(JSON.stringify(candidate)).not.toContain('ConfidentialMatter');expect(candidate['example.md']).toContain(f.identity.entries[0].label);
 expect(after.rulings[1].ruling).toBe(before.rulings[1].ruling);expect(after.rulings[1].caseId).toBe(f.presentation.plan.terms[0].label);expect(after.book[0].authority).toEqual(before.book[0].authority);
 const transform=presentationTransform(f.identity,f.presentation);expect(transform.reverse(after.book[0].summary)).toBe(before.book[0].summary);
});
it.each(['unregistered','changed register','duplicate label','duplicate original','existing label'])(
 'rejects unsafe presentation substitutions: %s',change=>{
 const f=fixture();
 if(change==='unregistered')f.presentation.plan.terms[0].original='not registered';
 if(change==='changed register')f.presentation.registeredHashes=[digest('different')];
 if(change==='duplicate label')f.presentation.plan.terms.push({...f.presentation.plan.terms[0],original:'CONFIDENTIALMATTER'});
 if(change==='duplicate original')f.presentation.plan.terms.push({...f.presentation.plan.terms[0],label:'vjs-private-id-'+'0'.repeat(64)});
 if(change==='existing label')f.source['example.md']+=f.presentation.plan.terms[0].label;
 expect(()=>projectCourtPresentation(f.source,f.identity,f.presentation)).toThrow();
});
it('does not relabel entrenched book metadata',()=>{
 const f=fixture(),book=JSON.parse(f.source['.justice/book.json']);book[0].entrenched=true;f.source['.justice/book.json']=JSON.stringify(book);
 expect(()=>projectCourtPresentation(f.source,f.identity,f.presentation)).toThrow('authority book');
});
it('rejects an identifier substitution that would change an authoritative holding',()=>{
 const f=fixture(),name='.justice/judgments/first-instance/2.md';f.source[name]=f.source[name].replace('Actual holding','ConfidentialMatter holding').replace(/payload: ([^\n]+)/,(_,p)=>{const value=JSON.parse(Buffer.from(p,'base64').toString());value.ruling='ConfidentialMatter holding';return 'payload: '+Buffer.from(JSON.stringify(value)).toString('base64');});
 expect(()=>projectCourtPresentation(f.source,f.identity,f.presentation)).toThrow('court record');
});
it('refuses an empty register',()=>{expect(()=>validatePresentation(fixture().presentation.plan,[])).toThrow('Empty');});
