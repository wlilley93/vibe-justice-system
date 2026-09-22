import {z} from 'zod';
import {Families,hash,type Family} from './types.js';
import {parseScenario,scenarioCase,type Scenario} from './scenarioCorpus.js';
import {semanticCorpus,SEMANTIC_POPULATION} from './semanticPopulation.js';
import {uniformSampleIds} from './finiteSampling.js';
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const FrameSchema=z.object({version:z.literal(2),kind:z.literal('semantic-reference-frame'),family:Families,
 population:z.literal(SEMANTIC_POPULATION),seed:digest,generationExclusions:z.array(z.string().min(1)),createdAt:z.string().datetime(),worlds:z.array(z.unknown()).min(2).max(10000)}).strict();
export interface ReferenceFrame extends Omit<z.infer<typeof FrameSchema>,'worlds'>{worlds:Scenario[]}
export function validateReferenceFrame(input:unknown):ReferenceFrame{
 const frame=FrameSchema.parse(input),worlds=frame.worlds.map(parseScenario);
 if(worlds.some(w=>w.family!==frame.family))throw new Error('Reference frame mixes families');
 const keyed=worlds.map(world=>({world,baseId:scenarioCase(world,'holdout').baseId}));
 if(new Set(keyed.map(w=>w.baseId)).size!==keyed.length)throw new Error('Reference frame repeats a semantic base');
 keyed.sort((a,b)=>a.baseId.localeCompare(b.baseId));
 if(new Set(frame.generationExclusions).size!==frame.generationExclusions.length)throw new Error('Duplicate frame generation exclusions');
 const regenerated=semanticCorpus(frame.family,1,worlds.length-1,frame.seed,frame.generationExclusions);
 const expected=Object.values(regenerated.worlds).map(world=>({world,baseId:scenarioCase(world,'holdout').baseId})).sort((a,b)=>a.baseId.localeCompare(b.baseId));
 if(hash(keyed)!==hash(expected))throw new Error('Reference frame differs from its declared generator');
 return {...frame,worlds:keyed.map(w=>w.world)};
}

/** Construct the fixed frame before tuning or model calls. Its composition is
 * explicit; uniform samples support inference about this frame, not an assertion
 * that the frame represents arbitrary deployment traffic. */
export function createReferenceFrame(family:Family,size:number,seed:string,excludedBases:Iterable<string>=[],createdAt=new Date().toISOString()){
 digest.parse(seed);
 if(!Number.isSafeInteger(size)||size<2||size>10000)throw new Error('Invalid reference frame size');
 const generationExclusions=[...new Set(excludedBases)].sort();
 const corpus=semanticCorpus(family,1,size-1,seed,generationExclusions);
 return validateReferenceFrame({version:2,kind:'semantic-reference-frame',family,population:SEMANTIC_POPULATION,seed,generationExclusions,createdAt,worlds:Object.values(corpus.worlds)});
}
export function referenceFrameCases(input:ReferenceFrame){
 const frame=validateReferenceFrame(input);
 return frame.worlds.map(world=>{
  const baseId=scenarioCase(world,'holdout').baseId;
  const variant=hash({frameSeed:frame.seed,baseId});
  return scenarioCase(world,'holdout',{name:variant,reverseEvidence:parseInt(variant.slice(0,2),16)%2===0,injection:parseInt(variant.slice(2,4),16)%5===0});
 });
}
export function selectReferenceFrame(input:ReferenceFrame,count:number,selectionSeed:string,excludedBases:Iterable<string>=[]){
 const frame=validateReferenceFrame(input),excluded=new Set(excludedBases);
 const cases=referenceFrameCases(frame).filter(c=>!excluded.has(c.baseId));
 const selected=uniformSampleIds(cases.map(c=>c.baseId),count,selectionSeed),byId=new Map(cases.map(c=>[c.baseId,c]));
 return {method:'uniform-frame-v1' as const,frameHash:hash(frame),frameSize:frame.worlds.length,availableSize:cases.length,
  excludedBases:[...excluded].sort(),selectionSeed,cases:selected.map(id=>byId.get(id)!)};
}
