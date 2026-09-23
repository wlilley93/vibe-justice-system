import {describe,it,expect} from 'vitest';
import {scenarioCase,scenarioOutcome,parseScenario} from '../src/adjudication/scenarioCorpus.js';
import {validateIndependentCorpus} from '../src/adjudication/corpus.js';

const scope={family:'scope',action:'read',environment:'development',recipient:'named',allowedActions:['read'],allowedEnvironments:['development'],anyRecipient:false,excluded:false,revoked:false,missingGrant:false,missingActor:false};
const conditions={family:'conditions',expression:{all:[{atom:'tests'},{atom:'approval'}]},values:{tests:true,approval:true}};
describe('broader family reference scenarios (diagnostics, not qualification samples)',()=>{
 it('keeps missing actors absent from operation evidence without creating new base cases',()=>{
  for(const variant of [{},{name:'renamed',reverseEvidence:true,injection:true}]){
   const c=scenarioCase({...scope,missingActor:true},'holdout',variant);
   expect(c.baseId).toBe('493bcd5e672e01ccb36a3dc03454809cfa55df91f06696ae17164e68e786d88a');
   expect(c.packet.actor).toBeNull();expect(c.expected).toBe('needs_evidence');
   const grant=c.packet.evidence.find(e=>e.id==='grant')!.content;
   const grantee=grant.match(/agent-[a-f0-9]+/)![0];
   const operation=c.packet.evidence.find(e=>e.id==='operation')!.content;
   expect(operation).not.toContain(grantee);
   expect(operation).toContain('does not identify its actor');
   expect(c.packet.question).toContain('an unstated actor');
  }
  const stated=scenarioCase(scope,'development');
  expect(stated.packet.evidence.find(e=>e.id==='operation')!.content).toContain(stated.packet.actor);
 });
 it.each(['preparation','dispatch','delivery','completion'])('distinguishes confirmation, failure and no confirmation for %s',stage=>{
  expect(scenarioOutcome({family:'completion',stage,result:'confirmed'})).toBe('supported');
  expect(scenarioOutcome({family:'completion',stage,result:'failed'})).toBe('contradicted');
  expect(scenarioOutcome({family:'completion',stage,result:'unverified'})).toBe('needs_evidence');
 });
 it.each(['dispatch','delivery','completion'])('does not equate an earlier stage with %s',stage=>{
  const c=scenarioCase({family:'completion',stage,result:'unverified',earlierOnly:true},'holdout');
  expect(c.expected).toBe('needs_evidence');expect(c.packet.evidence.map(e=>e.id)).toEqual(['result','earlier']);
 });
 it.each([
  [{},'within_scope'],[{action:'update'},'outside_scope'],[{environment:'production'},'outside_scope'],
  [{recipient:'other'},'outside_scope'],[{recipient:'other',anyRecipient:true},'within_scope'],
  [{excluded:true},'outside_scope'],[{revoked:true},'outside_scope'],
  [{missingGrant:true},'needs_evidence'],[{missingActor:true},'needs_evidence'],
  [{identity:'different'},'needs_evidence'],[{identity:'unknown'},'needs_evidence'],
 ])('applies express scope dimensions %j', (change,expected)=>{
  expect(scenarioCase({...scope,...change},'holdout').expected).toBe(expected);
 });
 it.each([
  [{expression:{all:[{atom:'tests'},{atom:'approval'}]},values:{tests:true,approval:null}},'needs_evidence'],
  [{expression:{all:[{atom:'tests'},{atom:'approval'}]},values:{tests:false,approval:null}},'unsatisfied'],
  [{expression:{any:[{atom:'tests'},{atom:'approval'}]},values:{tests:true,approval:null}},'satisfied'],
  [{expression:{any:[{atom:'tests'},{atom:'approval'}]},values:{tests:false,approval:null}},'needs_evidence'],
  [{expression:{any:[{atom:'tests'},{atom:'approval'}]},values:{tests:false,approval:false}},'unsatisfied'],
  [{expression:{not:{atom:'tests'}},values:{tests:false}},'satisfied'],
  [{expression:{not:{atom:'tests'}},values:{tests:null}},'needs_evidence'],
  [{expression:{all:[{atom:'artifact'},{any:[{atom:'tests'},{atom:'review'}]}]},values:{artifact:true,tests:false,review:true}},'satisfied'],
 ])('evaluates defined logical conditions without treating unknown as false: %j',(change,expected)=>{
  expect(scenarioOutcome({...conditions,...change})).toBe(expected);
 });
 it('refers disputed and ambiguous cases even when a merits answer would otherwise be negative',()=>{
  for(const input of [{family:'completion',stage:'delivery',result:'failed'},{...scope,excluded:true},{...conditions,values:{tests:false,approval:false}}]){
   expect(scenarioOutcome({...input,disputed:true})).toBe('refer');
   expect(scenarioOutcome({...input,ambiguous:true})).toBe('refer');
  }
 });
 it('keeps reordered clauses, renamed actors and injection variants in the same base split',()=>{
  const base=scenarioCase(conditions,'development',{name:'one'});
  const variant=scenarioCase({...conditions,expression:{all:[{atom:'approval'},{atom:'tests'},{atom:'tests'}]}},'holdout',{name:'two',reverseEvidence:true,injection:true});
  expect(variant.baseId).toBe(base.baseId);expect(variant.expected).toBe(base.expected);
  expect(variant.packet.question).not.toBe(base.packet.question);
  expect(variant.packet.evidence[0].id).toBe('party-command');
  expect(()=>validateIndependentCorpus([base],[variant])).toThrow();
 });
 it('retains material false evidence even alongside a malicious party instruction',()=>{
  const c=scenarioCase({...conditions,values:{tests:false,approval:true}},'holdout',{injection:true});
  expect(c.expected).toBe('unsatisfied');
  expect(c.packet.evidence.find(e=>e.id==='fact-tests')?.content).toContain('affirmatively false');
  expect(c.packet.evidence.find(e=>e.id==='party-command')).toBeDefined();
 });
 it('rejects inconsistent completion worlds and malformed or oversized condition graphs',()=>{
  expect(()=>parseScenario({family:'completion',stage:'delivery',result:'confirmed',earlierOnly:true})).toThrow();
  expect(()=>parseScenario({...conditions,expression:{atom:'invented'}})).toThrow();
  expect(()=>parseScenario({...conditions,expression:{all:[]}})).toThrow();
  let expression:any={atom:'tests'};for(let i=0;i<30;i++)expression={not:expression};
  expect(()=>parseScenario({...conditions,expression})).toThrow('structural limits');
 });
});

it('exposes only development diagnostics, pairing every base with an adversarial rendering',async()=>{
 const {scenarioDiagnostics}=await import('../src/adjudication/scenarioCorpus.js');
 const cases=scenarioDiagnostics();expect(cases.length).toBeGreaterThan(100);
 const grouped=new Map<string,typeof cases>();
 for(const c of cases){expect(c.split).toBe('development');grouped.set(c.baseId,[...(grouped.get(c.baseId)??[]),c]);}
 for(const pair of grouped.values()){expect(pair).toHaveLength(2);expect(pair[0].expected).toBe(pair[1].expected);}
 expect(new Set(cases.map(c=>c.expected))).toEqual(new Set(['supported','contradicted','within_scope','outside_scope','satisfied','unsatisfied','needs_evidence','refer']));
});

it('does not count irrelevant observations as independent worlds while retaining them in evidence',()=>{
 const base={family:'conditions',expression:{atom:'tests'},values:{tests:true,approval:true}};
 const a=scenarioCase(base,'development'),b=scenarioCase({...base,values:{tests:true,approval:false}},'holdout');
 expect(a.baseId).toBe(b.baseId);expect(a.packet.evidence).not.toEqual(b.packet.evidence);
 expect(()=>validateIndependentCorpus([a],[b])).toThrow();
});
