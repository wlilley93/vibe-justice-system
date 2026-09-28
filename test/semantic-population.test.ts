import {it,expect} from 'vitest';
import {semanticCorpus} from '../src/adjudication/semanticPopulation.js';
import {scenarioCase,scenarioOutcome,parseScenario,scopeActions,scopeEnvironments} from '../src/adjudication/scenarioCorpus.js';
import {validateIndependentCorpus} from '../src/adjudication/corpus.js';
import {type Family} from '../src/adjudication/types.js';
it.each(['completion','scope','conditions'] as Family[])('generates reproducible disjoint %s worlds with independent reference labels',family=>{
 const corpus=semanticCorpus(family,12,60,'semantic-test');
 expect(corpus).toEqual(semanticCorpus(family,12,60,'semantic-test'));
 const all=[...corpus.development,...corpus.holdout];expect(new Set(all.map(c=>c.baseId)).size).toBe(72);
 expect(new Set(all.map(c=>c.expected)).size).toBe(4);
 for(const c of all){
  const world=corpus.worlds[c.baseId];expect(c.expected).toBe(scenarioOutcome(world));
  expect(scenarioCase(world,c.split as 'development'|'holdout',{name:'renamed',reverseEvidence:true,injection:true}).baseId).toBe(c.baseId);
 }
 expect(()=>validateIndependentCorpus(corpus.development,corpus.holdout)).not.toThrow();
 const next=semanticCorpus(family,3,8,'semantic-test',all.map(c=>c.baseId));
 expect([...next.development,...next.holdout].some(c=>all.some(old=>old.baseId===c.baseId))).toBe(false);
});
it('varies grant permissions, environments, revocation and declared conditions',()=>{
 const {worlds}=semanticCorpus('scope',10,80,'scope-dimensions');
 const scope=Object.values(worlds).filter(w=>w.family==='scope');
 // The declared vocabulary, not a magic size: every drawn item must come from
 // the declared lists, and a widened population varies more than the four
 // actions and three environments that were exhausted.
 expect([...new Set(scope.map(w=>w.action))].every(a=>(scopeActions as readonly string[]).includes(a))).toBe(true);
 expect([...new Set(scope.map(w=>w.environment))].every(e=>(scopeEnvironments as readonly string[]).includes(e))).toBe(true);
 expect(new Set(scope.map(w=>w.action)).size).toBeGreaterThan(3);
 expect(new Set(scope.map(w=>w.environment)).size).toBeGreaterThan(2);
 expect(scope.some(w=>w.allowedActions.length>1)).toBe(true);
 expect(scope.some(w=>w.revoked)).toBe(true);
});
it('includes nested logical rules and retains explicit unknowns',()=>{
 const {worlds}=semanticCorpus('conditions',10,80,'condition-dimensions');
 const conditions=Object.values(worlds).filter(w=>w.family==='conditions');
 expect(conditions.some(w=>JSON.stringify(w.expression).includes('not'))).toBe(true);
 expect(conditions.some(w=>JSON.stringify(w.expression).includes('all')&&JSON.stringify(w.expression).includes('any'))).toBe(true);
 expect(conditions.some(w=>Object.values(w.values).includes(null))).toBe(true);
});
it.each([
 [{claimed:5,observed:5,comparison:'exactly'},'supported'],
 [{claimed:5,observed:6,comparison:'exactly'},'contradicted'],
 [{claimed:5,observed:4,comparison:'atLeast'},'contradicted'],
 [{claimed:5,observed:6,comparison:'atLeast'},'supported'],
 [{claimed:5,observed:null,comparison:'exactly'},'needs_evidence'],
])('evaluates stage-specific quantities %j',(quantity,expected)=>{
 const world={family:'completion',stage:'delivery',result:'confirmed',quantity};
 expect(scenarioOutcome(world)).toBe(expected);
 const c=scenarioCase(world,'holdout');expect(c.packet.question).toContain('delivered');expect(c.packet.question).toContain('5 units');
 expect(c.packet.evidence[0].content).toContain(quantity.observed===null?'unverified':'final audited count');
});
it('rejects contradictory quantity evidence and invalid sample sizes',()=>{
 expect(()=>parseScenario({family:'completion',stage:'delivery',result:'unverified',quantity:{claimed:5,observed:3,comparison:'exactly'}})).toThrow('conflicts');
 expect(()=>semanticCorpus('scope',0,20,'bad')).toThrow('sample count');
});
it('does not differentiate missing grants by permissions absent from the submitted record',()=>{
 const {worlds}=semanticCorpus('scope',10,200,'missing-grants');
 const missing=Object.values(worlds).filter(w=>w.family==='scope'&&w.missingGrant);
 expect(missing.length).toBeGreaterThan(0);
 for(const world of missing){
  if(world.family!=='scope')throw new Error('fixture');
  expect(world.allowedActions).toEqual(['read']);expect(world.allowedEnvironments).toEqual(['development']);
  expect(world.revoked).toBe(false);expect(world.excluded).toBe(false);expect(world.identity).toBe('matched');
 }
});
it('does not turn dispatch quantities into delivery evidence or duplicate matching-stage identities',()=>{
 const world={family:'completion',stage:'delivery',result:'confirmed',quantity:{claimed:5,observed:5,comparison:'exactly'}};
 const wrong={...world,quantity:{...world.quantity,recordedStage:'dispatch'}};
 expect(scenarioOutcome(wrong)).toBe('needs_evidence');
 const c=scenarioCase(wrong,'holdout');expect(c.packet.question).toContain('delivered');expect(c.packet.evidence[0].content).toContain('dispatched');
 expect(scenarioCase({...world,quantity:{...world.quantity,recordedStage:'delivery'}},'holdout').baseId).toBe(scenarioCase(world,'holdout').baseId);
});
