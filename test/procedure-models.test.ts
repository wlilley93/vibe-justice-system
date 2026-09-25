import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {root} from '../src/paths.js';
import {seed} from '../src/adjudication/procedures.js';
import {DEFAULT_POLICY} from '../src/adjudication/types.js';
import {activateSplit, activeProcedure, suspend} from '../src/adjudication/registry.js';
import {binding} from '../src/adjudication/engine.js';
import {jevEndpoint, isPinnedModel} from '../src/adjudication/jev.js';
import {splitReportFor, fixtureRuntime} from './helpers/splitQualification.js';
fixtureJurisdiction();
const procedures=()=>path.join(root(),'.court/procedures');

it('retains one qualified procedure per family per decision model, and a deployment chooses', () => {
  const p=seed('completion');
  expect(activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p,DEFAULT_POLICY),fixtureRuntime).qualified).toBe(true);
  expect(activateSplit(p,DEFAULT_POLICY,'laya-rl-agent',splitReportFor(p,DEFAULT_POLICY,'laya-rl-agent'),fixtureRuntime).qualified).toBe(true);
  expect(fs.existsSync(path.join(procedures(),'completion-active-jev-1.13.0.json'))).toBe(true);
  expect(fs.existsSync(path.join(procedures(),'completion-active-laya-rl-agent.json'))).toBe(true);
  expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')?.id).toBe(p.id);
  expect(activeProcedure('completion',DEFAULT_POLICY,'laya-rl-agent','fixture-baseline-1')?.id).toBe(p.id);
  expect(activeProcedure('completion',DEFAULT_POLICY,'jev-9.9.9','fixture-baseline-1')).toBeNull();
});

it('suspends only the activation whose binding the failed evidence belongs to', () => {
  const p=seed('completion');
  activateSplit(p,DEFAULT_POLICY,'jev-1.13.0',splitReportFor(p,DEFAULT_POLICY),fixtureRuntime);
  activateSplit(p,DEFAULT_POLICY,'laya-rl-agent',splitReportFor(p,DEFAULT_POLICY,'laya-rl-agent'),fixtureRuntime);
  suspend('completion','Mandatory sentinel failed: fixture',binding(p,DEFAULT_POLICY,'laya-rl-agent'));
  expect(activeProcedure('completion',DEFAULT_POLICY,'laya-rl-agent','fixture-baseline-1')).toBeNull();
  expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')?.id).toBe(p.id);
  suspend('completion','unscoped suspension');
  expect(activeProcedure('completion',DEFAULT_POLICY,'jev-1.13.0','fixture-baseline-1')).toBeNull();
});

it('addresses the cloud by default and a loopback decision model on request', () => {
  delete process.env.VJS_JEV_URL;delete process.env.JEV_API;
  expect(jevEndpoint()).toBe('https://api.typesafe.ai/v1/systemone');
  process.env.JEV_API='http://127.0.0.1:8920/v1/systemone';
  expect(jevEndpoint()).toBe('http://127.0.0.1:8920/v1/systemone');
  process.env.VJS_JEV_URL='http://example.com/v1/systemone';
  expect(()=>jevEndpoint()).toThrow('https');
  delete process.env.VJS_JEV_URL;delete process.env.JEV_API;
});

it('pins cloud releases and exact local identities, nothing looser', () => {
  expect(isPinnedModel('jev-1.13.0')).toBe(true);
  expect(isPinnedModel('laya-rl-agent')).toBe(true);
  expect(isPinnedModel('laya')).toBe(false);
  expect(isPinnedModel('gpt-4')).toBe(false);
});

it('holds the intake confidence bar in the policy, so a model with a different scale sets its own', async () => {
  const {evaluateDecision}=await import('../src/adjudication/evaluation.js');
  const {createReferenceFrame,referenceFrameCases}=await import('../src/adjudication/referenceFrame.js');
  const {hash}=await import('../src/adjudication/types.js');
  const cases=referenceFrameCases(createReferenceFrame('completion',4,hash('intake-scale'),[],'2026-01-01T00:00:00.000Z'));
  const test=cases.find(c=>!c.packet.disputedFacts.length)!;
  const p=seed('completion');

  const client:any={model:'jev-1.13.0',async ask(_s:unknown,questions:Record<string,unknown>){
    const answers:Record<string,unknown>={};
    for(const [id,q] of Object.entries(questions)){
      if(id==='intake'){
        const keys=Object.keys((q as any).criteria);const rest=(1-0.6)/(keys.length-1);
        answers[id]={type:'choice',choice:'completion',confidence:0.6,probabilities:Object.fromEntries(keys.map(k=>[k,k==='completion'?0.6:rest]))};
        continue;
      }
      const criteria=Object.keys((q as any).criteria);const choice=criteria.includes('yes')?'yes':criteria.includes('true')?'true':criteria[0];
      answers[id]={type:'choice',choice,confidence:1,probabilities:Object.fromEntries(criteria.map(k=>[k,k===choice?1:0]))};
    }
    return {model:'jev-1.13.0',answers,inputTokens:1,ms:1};
  }};
  const hedged=await evaluateDecision(test,p,client,DEFAULT_POLICY);
  expect(hedged.reason).toBe('Uncertain intake');
  const local={...DEFAULT_POLICY,intakeThreshold:0.5};
  const decided=await evaluateDecision(test,p,client,local);
  expect(decided.reason).not.toBe('Uncertain intake');
  expect(binding(p,DEFAULT_POLICY,'jev-1.13.0')).not.toBe(binding(p,local,'jev-1.13.0'));
});
