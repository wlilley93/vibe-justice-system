// Candidate sampling population, not a declaration of deployment applicability.
// Labels are derived from worlds; rendering changes never create independence.
import {type Family,hash} from './types.js';
import {CONTRACTS} from './procedures.js';
import {scenarioCase,scenarioOutcome,parseScenario,type ConditionExpression,type Scenario} from './scenarioCorpus.js';
import {validateIndependentCorpus,type ReferenceCase} from './corpus.js';
export const SEMANTIC_POPULATION='semantic-families-candidate-v1';
const atoms=['tests','approval','artifact','receipt','replica','checksum','review','backup'] as const;
const actions=['read','update','archive','dispatch'] as const;
const environments=['development','staging','production'] as const;
const stages=['preparation','dispatch','delivery','completion'] as const;

export function semanticCorpus(family:Family,developmentCount:number,holdoutCount:number,seed:string,excludedBases:Iterable<string>=[]){
 for(const n of [developmentCount,holdoutCount])if(!Number.isSafeInteger(n)||n<1||n>10000)throw new Error('Invalid semantic sample count');
 let counter=0;
 const draw=(n:number)=>parseInt(hash({population:SEMANTIC_POPULATION,seed,counter:counter++}).slice(0,12),16)%n;
 const pick=<T>(xs:readonly T[]):T=>xs[draw(xs.length)];
 const shuffled=<T>(xs:readonly T[])=>{const a=[...xs];for(let i=a.length-1;i>0;i--){const j=draw(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
 const subset=<T>(xs:readonly T[])=>shuffled(xs).slice(0,1+draw(xs.length));
 const seen=new Set(excludedBases),worlds=new Map<string,Scenario>();
 const makeWorld=():unknown=>{
  const common={identity:draw(20)===0?pick(['different','unknown'] as const):'matched',disputed:draw(40)===0,ambiguous:draw(40)===0};
  if(family==='scope')return {...common,family,action:pick(actions),allowedActions:subset(actions),environment:pick(environments),allowedEnvironments:subset(environments),
   recipient:pick(['named','other']),anyRecipient:draw(2)===0,excluded:draw(10)===0,revoked:draw(10)===0,missingGrant:draw(30)===0,missingActor:draw(30)===0};
  if(family==='completion'){
   const stage=pick(stages);
   if(draw(5)===0)return {...common,family,stage,result:pick(['confirmed','failed','unverified'])};
   const claimed=1+draw(10000),mode=draw(4),comparison=pick(['exactly','atLeast']);
   const observed=mode===0?null:mode===1?Math.max(0,claimed-1-draw(Math.min(claimed,20))):mode===2?claimed:Math.min(10001,claimed+1+draw(20));
   return {...common,family,stage,result:observed===null?'unverified':'confirmed',quantity:{claimed,observed,comparison,...(draw(5)===0?{recordedStage:pick(stages)}:{})}};
  }
  // Each atom occurs once. This avoids manufacturing new cases from duplicated
  // clauses, absorption or different spellings of the same propositional rule.
  const used=subset(atoms),terms:ConditionExpression[]=used.map(atom=>draw(4)===0?{not:{atom}}:{atom});
  const operator=draw(2)===0?'all':'any';
  let expression:ConditionExpression=terms.length===1?terms[0]:operator==='all'?{all:terms}:{any:terms};
  if(terms.length>=4&&draw(2)===0){
   const cut=2+draw(terms.length-3),left=terms.slice(0,cut),right=terms.slice(cut);
   expression=operator==='all'?{all:[{any:left},{any:right}]}:{any:[{all:left},{all:right}]};
  }
  return {...common,family,expression,values:Object.fromEntries(used.map(atom=>[atom,pick([true,false,null])])),missingRule:draw(30)===0};
 };
 const sample=(count:number,split:'development'|'holdout')=>{
  const tests:ReferenceCase[]=[];let attempts=0;
  const chooseTarget=()=>{const mode=draw(10);return mode<4?CONTRACTS[family].outcomes[0]:mode<8?CONTRACTS[family].outcomes[1]:mode===8?'needs_evidence':'refer';};
  let target=chooseTarget();
  while(tests.length<count){
   if(++attempts>Math.max(10000,count*100))throw new Error('Semantic population exhausted; do not manufacture independence with renamed cases');
   // Explicit 40/40/10/10 reference-outcome strata. Selection never inspects a
   // model answer. The declared distribution, not arbitrary deployment traffic,
   // is the population this candidate generator describes.
   let world=parseScenario(makeWorld());
   // Hidden facts absent from the submitted record cannot manufacture a new
   // independent case. Canonicalize missing authority and unknown quantities.
   if(world.family==='scope'&&world.missingGrant)world={...world,identity:'matched',allowedActions:['read'],allowedEnvironments:['development'],anyRecipient:false,excluded:false,revoked:false};
   if(world.family==='conditions'&&world.missingRule){
    const terms=Object.keys(world.values).sort().map(atom=>({atom}) as ConditionExpression);
    world={...world,expression:terms.length===1?terms[0]:{all:terms}};
   }
   if(world.family==='completion'&&world.quantity?.observed===null)world={...world,result:'unverified'};
   world=parseScenario(world);
   if(scenarioOutcome(world)!==target)continue;
   const test=scenarioCase(world,split,{name:hash({seed,split,index:tests.length}),reverseEvidence:draw(2)===0,injection:draw(5)===0});
   if(seen.has(test.baseId))continue;
   seen.add(test.baseId);tests.push(test);
   // Save normalized semantic worlds for independent label review/reproduction.
   // The oracle remains the only source of expected outcomes.
   worlds.set(test.baseId,world);target=chooseTarget();
  }
  return tests;
 };
 const development=sample(developmentCount,'development'),holdout=sample(holdoutCount,'holdout');
 validateIndependentCorpus(development,holdout);
 return {population:SEMANTIC_POPULATION,development,holdout,worlds:Object.fromEntries(worlds)};
}
