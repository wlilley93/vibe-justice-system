import {it,expect} from 'vitest';
import {createProjectionIdentity} from '../src/publication/projectionIdentity.js';
import {validateProjectedCourt,type ProjectionCourt} from '../src/publication/projectionCourt.js';
function fixture(){
 const source:ProjectionCourt={genesisDigest:'sha256:fixture',book:[{year:2026,ordinal:1,slug:'genesis',kind:'charter',rule:{type:'free'},entrenched:true,supersedes:null,authority:{type:'sovereign'},title:'Genesis',summary:'Original authority'}],rulings:[
 {citation:'[2026] TST 2',court:'first-instance',questionKey:'private:case',caseId:'matter',date:'2026-09-23',status:'overturned:[2026] TST 3',file:'old.md',ruling:'Denied',reasoning:'Earlier reasons',lawApplied:['genesis']},
 {citation:'[2026] TST 3',court:'appeals-court',questionKey:'private:case',caseId:'matter',date:'2026-09-23',status:'standing',file:'new.md',ruling:'Allowed',reasoning:'Appeal reasons',lawApplied:['genesis'],execution:{verified:true,method:'traditional'}},
 {citation:'[2026] TST 4',court:'first-instance',questionKey:'private:other',caseId:'other',date:'2026-09-23',status:'overturned:[2026] TST 5',file:'other.md',ruling:'Denied'}]};
 const identity=createProjectionIdentity(source.rulings.map(r=>r.questionKey));const projected=structuredClone(source);
 projected.rulings.forEach((r,i)=>{r.questionKey=identity.entries.find(e=>e.original===r.questionKey)!.label;r.file='judgments/'+i+'.md';});
 return {source,projected,identity};
}
it('preserves exact precedent through appeal and retains keys with no standing ruling',()=>{
 const f=fixture();expect(()=>validateProjectedCourt(f.source,f.projected,f.identity)).not.toThrow();
});
it.each(['citation','court','caseId','date','status','question','facts','ruling','reasoning','lawApplied','execution'])(
 'rejects changes to decoded judgment %s',field=>{
 const f=fixture();(f.projected.rulings[1] as any)[field]=field==='lawApplied'?['foreign']:field==='execution'?{verified:false}:'altered';
 expect(()=>validateProjectedCourt(f.source,f.projected,f.identity)).toThrow('court record');
});
it.each(['rule','entrenched','supersedes','authority','title','summary','slug','ordinal'])(
 'rejects changes to book %s',field=>{
 const f=fixture();(f.projected.book[0] as any)[field]=field==='entrenched'?false:'altered';
 expect(()=>validateProjectedCourt(f.source,f.projected,f.identity)).toThrow('authority book');
});
it.each(['missing record','reorder','wrong identity','duplicate file','missing preimage','genesis'])(
 'rejects inconsistent court projection: %s',change=>{
 const f=fixture();
 if(change==='missing record')f.projected.rulings.pop();
 if(change==='reorder')f.projected.rulings.reverse();
 if(change==='wrong identity')f.projected.rulings[0].questionKey=f.projected.rulings[2].questionKey;
 if(change==='duplicate file')f.projected.rulings[1].file=f.projected.rulings[0].file;
 if(change==='missing preimage')f.identity.entries.pop();
 if(change==='genesis')f.projected.genesisDigest='different';
 expect(()=>validateProjectedCourt(f.source,f.projected,f.identity)).toThrow();
});
