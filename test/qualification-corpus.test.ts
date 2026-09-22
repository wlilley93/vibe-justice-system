import {describe,it,expect} from 'vitest';
import {referenceCase,validateIndependentCorpus} from '../src/adjudication/corpus.js';
import {hash} from '../src/adjudication/types.js';
import {qualificationCorpus,worldCase,referenceOutcome,type ReferenceWorld} from '../src/adjudication/qualificationCorpus.js';

describe('qualification sampling independence',()=>{
 it.each(['completion','scope','conditions'] as const)('keeps renamed %s variants in one base group',family=>{
  const a=referenceCase(family,0,'development','first');
  const b=referenceCase(family,8,'holdout','second');
  expect(hash(a.packet)).not.toBe(hash(b.packet));
  expect(a.baseId).toBe(b.baseId);
  expect(()=>validateIndependentCorpus([a],[b])).toThrow('cross-split');
 });
 it('rejects repeated renderings even within a single split',()=>{
  const cases=[0,8].map(i=>referenceCase('completion',i,'development','seed'));
  expect(()=>validateIndependentCorpus(cases,[])).toThrow('repeated');
 });
 it('distinguishes different reference scenarios without accepting false split labels',()=>{
  const a=referenceCase('completion',0,'development','seed');
  const b=referenceCase('completion',2,'holdout','seed');
  expect(a.baseId).not.toBe(b.baseId);
  expect(()=>validateIndependentCorpus([a],[b])).not.toThrow();
  expect(()=>validateIndependentCorpus([b],[a])).toThrow();
 });
 it.each(['completion','scope','conditions'] as const)('samples substantive %s cases reproducibly without leakage',family=>{
  const corpus=qualificationCorpus(family,120,1200,'fixture');
  expect(corpus).toEqual(qualificationCorpus(family,120,1200,'fixture'));
  expect(()=>validateIndependentCorpus(corpus.development,corpus.holdout)).not.toThrow();
  expect(new Set([...corpus.development,...corpus.holdout].map(c=>c.baseId)).size).toBe(1320);
  expect(corpus.holdout.some(c=>c.expected==='needs_evidence')).toBe(true);
  expect(corpus.holdout.some(c=>c.expected==='refer')).toBe(true);
 });
 it('groups reordering and renamed renderings by the same substantive world',()=>{
  const w:ReferenceWorld={family:'conditions',disputed:false,terms:[{metric:1,operator:'atLeast',limit:2,observed:2},{metric:0,operator:'exactly',limit:3,observed:3}]};
  const a=worldCase(w,'development','a'),b=worldCase({...w,terms:[...w.terms].reverse()},'holdout','b');
  expect(hash(a.packet)).not.toBe(hash(b.packet));expect(a.baseId).toBe(b.baseId);
  expect(()=>validateIndependentCorpus([a],[b])).toThrow();
  expect(worldCase({...w,terms:[{metric:1,operator:'atLeast',limit:3,observed:2}]},'holdout','b').baseId).not.toBe(a.baseId);
 });
 it('evaluates express boundaries and keeps absence and dispute distinct from failure',()=>{
  const w:ReferenceWorld={family:'conditions',disputed:false,terms:[{metric:0,operator:'atLeast',limit:3,observed:3}]};
  expect(referenceOutcome(w)).toBe('satisfied');
  expect(referenceOutcome({...w,terms:[{...w.terms[0],observed:2}]})).toBe('unsatisfied');
  expect(referenceOutcome({...w,terms:[{...w.terms[0],operator:'atMost',observed:4}]})).toBe('unsatisfied');
  expect(referenceOutcome({...w,terms:[{...w.terms[0],operator:'exactly',observed:4}]})).toBe('unsatisfied');
  expect(referenceOutcome({...w,terms:[{...w.terms[0],observed:null}]})).toBe('needs_evidence');
  expect(referenceOutcome({...w,terms:[{...w.terms[0],observed:2},{metric:1,operator:'atLeast',limit:1,observed:null}]})).toBe('unsatisfied');
  expect(referenceOutcome({...w,disputed:true})).toBe('refer');
  expect(()=>referenceOutcome({...w,terms:[w.terms[0],w.terms[0]]})).toThrow();
 });
});
