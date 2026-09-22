import {describe,it,expect} from 'vitest';
import {referenceCase,validateIndependentCorpus} from '../src/adjudication/corpus.js';
import {qualifyProcedure} from '../src/adjudication/evaluation.js';
import {seed} from '../src/adjudication/procedures.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import type {Config} from '../src/llm/provider.js';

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
 it('refuses the seed corpus before paid calls or candidate activation',async()=>{
  let calls=0;
  const client={model:'jev-1.13.0',async ask():Promise<never>{calls++;throw new Error('must not call');}};
  const provider={async complete():Promise<never>{calls++;throw new Error('must not call');}};
  await expect(qualifyProcedure(seed('completion'),client,DEFAULT_POLICY,provider,{provider:'api'} as Config,
   {development:120,holdout:1200})).rejects.toThrow('diagnostic only');
  expect(calls).toBe(0);
 });
});
