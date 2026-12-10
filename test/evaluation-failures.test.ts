import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect} from 'vitest';
import {evaluateDecision} from '../src/adjudication/evaluation.js';
import {createReferenceFrame,referenceFrameCases} from '../src/adjudication/referenceFrame.js';
import {seed} from '../src/adjudication/procedures.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import type {DecisionClient} from '../src/adjudication/jev.js';
fixtureJurisdiction();

const cases=referenceFrameCases(createReferenceFrame('completion',4,hash('failure-fixture'),[],'2026-01-01T00:00:00.000Z'));
const test=cases.find(c=>!c.packet.disputedFacts.length)!;
const p=seed('completion');
const failing=(error:Error):DecisionClient=>({model:'jev-1.13.0',async ask(){throw error;}});
const answering=(answer:unknown,model='jev-1.13.0'):DecisionClient=>({model:'jev-1.13.0',async ask(){return {model,answers:{intake:answer as never},inputTokens:1,ms:1};}});

it('pauses the run on provider billing or transport failure instead of recording a referral',async()=>{
 await expect(evaluateDecision(test,p,failing(new Error('Jev HTTP 402')),DEFAULT_POLICY)).rejects.toThrow('Jev HTTP 402');
 await expect(evaluateDecision(test,p,failing(new TypeError('fetch failed')),DEFAULT_POLICY)).rejects.toThrow('fetch failed');
});

it('keeps decision-level events as referrals',async()=>{
 const deadline=await evaluateDecision(test,p,failing(new Error('Jev execution deadline exceeded')),DEFAULT_POLICY);
 expect(deadline.actual).toBe('refer');
 const invalid=await evaluateDecision(test,p,answering({type:'choice',choice:'nope',confidence:1,probabilities:{yes:1,no:0,unknown:0}}),DEFAULT_POLICY);
 expect(invalid.actual).toBe('refer');
});

it('pauses on a provider that replaces the pinned model version',async()=>{
 const drift=answering({type:'choice',choice:'completion',confidence:1,probabilities:{completion:1,scope:0,conditions:0,other:0}},'jev-1.13.1');
 await expect(evaluateDecision(test,p,drift,DEFAULT_POLICY)).rejects.toThrow('Jev model version mismatch');
});
