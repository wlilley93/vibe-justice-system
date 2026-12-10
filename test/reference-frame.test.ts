import {it,expect} from 'vitest';
import {createReferenceFrame,validateReferenceFrame,referenceFrameCases,selectReferenceFrame} from '../src/adjudication/referenceFrame.js';
import {scenarioOutcome} from '../src/adjudication/scenarioCorpus.js';
import {hash} from '../src/adjudication/types.js';
const createdAt='2026-09-22T00:00:00.000Z';
it('freezes a reproducible frame with rule-derived labels and reproducible rendering',()=>{
 const frame=createReferenceFrame('scope',80,hash('frame'),[],createdAt);
 expect(frame).toEqual(createReferenceFrame('scope',80,hash('frame'),[],createdAt));
 const cases=referenceFrameCases(frame);
 expect(cases).toHaveLength(80);
 cases.forEach((c,i)=>expect(c.expected).toBe(scenarioOutcome(frame.worlds[i])));
 expect(validateReferenceFrame({...frame,worlds:[...frame.worlds].reverse()})).toEqual(frame);
});
it('selects an untouched subset by identity alone after excluding development cases',()=>{
 const frame=createReferenceFrame('conditions',100,hash('frame'),[],createdAt);
 const development=selectReferenceFrame(frame,20,hash('development'));
 const holdout=selectReferenceFrame(frame,50,hash('holdout'),development.cases.map(c=>c.baseId));
 expect(holdout.availableSize).toBe(80);expect(holdout.frameHash).toBe(hash(frame));
 expect(holdout.cases.some(c=>development.cases.some(d=>d.baseId===c.baseId))).toBe(false);
 expect(selectReferenceFrame(frame,50,hash('holdout'),development.cases.map(c=>c.baseId))).toEqual(holdout);
 expect(()=>selectReferenceFrame(frame,81,hash('holdout'),development.cases.map(c=>c.baseId))).toThrow();
});
it('rejects duplicate worlds, caller-supplied labels and mixed families',()=>{
 const frame=createReferenceFrame('completion',20,hash('frame'),[],createdAt);
 expect(()=>validateReferenceFrame({...frame,worlds:[frame.worlds[0],frame.worlds[0]]})).toThrow('repeats');
 expect(()=>validateReferenceFrame({...frame,expected:'supported'})).toThrow();
 expect(()=>validateReferenceFrame({...frame,worlds:[...frame.worlds,{family:'conditions',expression:{atom:'tests'},values:{tests:true}}]})).toThrow('mixes');
});
it('excludes prior exposures during frame construction and changes identity with substantive inputs',()=>{
 const frame=createReferenceFrame('scope',30,hash('frame'),[],createdAt),seen=referenceFrameCases(frame).map(c=>c.baseId);
 const other=createReferenceFrame('scope',30,hash('frame'),seen,createdAt);
 expect(referenceFrameCases(other).some(c=>seen.includes(c.baseId))).toBe(false);
 expect(hash(frame)).not.toBe(hash(other));
 expect(hash({...frame,seed:hash('another rendering')})).not.toBe(hash(frame));
});

it('reconstructs the declared generator rather than accepting a hand-picked valid world set',()=>{
 const frame=createReferenceFrame('scope',30,hash('seed-proof'),[],createdAt);
 const changed=structuredClone(frame);
 const world=changed.worlds.find(w=>w.family==='scope'&&!w.missingGrant)!;
 if(world.family!=='scope')throw new Error('fixture');world.revoked=!world.revoked;
 expect(()=>validateReferenceFrame(changed)).toThrow();
 expect(()=>validateReferenceFrame({...frame,seed:hash('replacement')})).toThrow('declared generator');
 expect(()=>validateReferenceFrame({...frame,version:1})).toThrow();
});

it('retains named sentinel exposure identities without treating them as generated worlds',()=>{
 const frame=createReferenceFrame('scope',10,hash('sentinel-exposure'),['scope:sentinel:injection'],createdAt);
 expect(frame.generationExclusions).toEqual(['scope:sentinel:injection']);
 expect(validateReferenceFrame(frame)).toEqual(frame);
});
