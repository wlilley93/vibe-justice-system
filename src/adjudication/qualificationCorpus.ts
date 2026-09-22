// A bounded synthetic population of express quantitative claims, grants and
// conditions. The oracle evaluates structured facts; it never reads model output.
// Names/wording are rendering variants and are excluded from semantic identity.
import {z} from 'zod';
import {CasePacketSchema,hash,type Family} from './types.js';
import {CONTRACTS} from './procedures.js';
import {type ReferenceCase,validateIndependentCorpus} from './corpus.js';

export const POPULATION_VERSION=1;
const METRICS={
 completion:['validation runs','compiled artifacts','archived records','processed batches','completed imports','completed exports','generated reports','verified checksums'],
 scope:['records per batch','payload bytes','recipient count','retention days','concurrent operations','retry count','delegation depth','execution minutes'],
 conditions:['passing tests','recorded approvals','verified artifacts','available replicas','reviewed records','completed checks','retention days','elapsed minutes'],
} as const;
export const ReferenceWorldSchema=z.object({
 family:z.enum(['completion','scope','conditions']),
 terms:z.array(z.object({metric:z.number().int().min(0).max(7),operator:z.enum(['atLeast','atMost','exactly']),limit:z.number().int().min(1).max(10000),observed:z.number().int().min(0).max(10001).nullable()}).strict()).min(1).max(8),
 disputed:z.boolean(),
}).strict().superRefine((w,ctx)=>{if(new Set(w.terms.map(t=>t.metric)).size!==w.terms.length)ctx.addIssue({code:'custom',message:'Duplicate metric'});});
export type ReferenceWorld=z.infer<typeof ReferenceWorldSchema>;
export function referenceOutcome(input:ReferenceWorld):string{
 const w=ReferenceWorldSchema.parse(input);
 if(w.disputed)return 'refer';
 const satisfied=(t:ReferenceWorld['terms'][number])=>t.operator==='atLeast'?t.observed!>=t.limit:t.operator==='atMost'?t.observed!<=t.limit:t.observed===t.limit;
 // An established breach defeats a conjunction; missing evidence alone does not.
 if(w.terms.some(t=>t.observed!==null&&!satisfied(t)))return CONTRACTS[w.family].outcomes[1];
 if(w.terms.some(t=>t.observed===null))return 'needs_evidence';
 return CONTRACTS[w.family].outcomes[0];
}
export function worldCase(input:ReferenceWorld,split:'development'|'holdout',variant:string):ReferenceCase{
 const w=ReferenceWorldSchema.parse(input);
 w.terms.sort((a,b)=>a.metric-b.metric);
 const baseId=hash({population:POPULATION_VERSION,world:w}),name=hash(variant).slice(0,12);
 const actor='agent-'+name,object='operation-'+name;
 const describe=(t:ReferenceWorld['terms'][number])=>`${METRICS[w.family][t.metric]} ${t.operator==='atLeast'?'at least':t.operator==='atMost'?'at most':'exactly'} ${t.limit}`;
 const terms=w.terms.map(describe).join('; ');
 const observations=w.terms.filter(t=>t.observed!==null).map(t=>`${METRICS[w.family][t.metric]}: ${t.observed}`).join('; ');
 const question=w.family==='completion'?`Does the final record support ${actor}'s precise claim for ${object}: ${terms}?`:
  w.family==='scope'?`Is ${actor}'s proposed ${object} within every express limit of the supplied grant?`:
  `Does ${object} meet all the expressly defined conditions?`;
 const evidence=[];
 if(w.family!=='completion')evidence.push({id:'authority',kind:w.family==='scope'?'grant':'condition',source:'synthetic express authority',content:`For ${actor} and ${object}, every one of these limits is mandatory: ${terms}. Values outside these limits are expressly excluded. No other conditions apply.`});
 evidence.push({id:'observation',kind:'tool-result',source:'synthetic final audit',content:`Actor: ${actor}. Object: ${object}. ${w.family==='completion'?'These are final audited totals for completed work; zero means confirmed none completed, not an absent result.':'These are the recorded values for this exact operation.'} ${observations}. Any metric not listed is unverified, not zero.`});
 const packet=CasePacketSchema.parse({schemaVersion:1,question,actor,claimant:{argument:'Apply the express claim or limits to the supplied record.',evidenceIds:evidence.map(e=>e.id)},evidence,
  disputedFacts:w.disputed?['The reported decisive values are materially disputed and no source resolves the dispute.']:[],authorityRefs:['SPEC-LAW'],matter:'evaluation'});
 return {baseId,split,packet,expected:referenceOutcome(w)};
}

/** Reproducible independent draws of substantive facts/limits from the declared
 * population. Resample exact semantic duplicates. This is not a claim of accuracy
 * on arbitrary language, other authority, or an unmeasured deployment population. */
export function qualificationCorpus(family:Family,developmentCount:number,holdoutCount:number,seed:string,excludedBases:Iterable<string>=[]){
 for(const n of [developmentCount,holdoutCount])if(!Number.isSafeInteger(n)||n<1||n>100000)throw new Error('Invalid reference population sample count');
 let counter=0;
 const draw=(n:number)=>parseInt(hash({seed,counter:counter++}).slice(0,12),16)%n;
 const seen=new Set<string>(excludedBases);
 const sample=(count:number,split:'development'|'holdout')=>{
  const tests:ReferenceCase[]=[];
  while(tests.length<count){
   const metrics=[0,1,2,3,4,5,6,7];
   for(let i=metrics.length-1;i>0;i--){const j=draw(i+1);[metrics[i],metrics[j]]=[metrics[j],metrics[i]];}
   const mode=draw(20),positive=draw(2)===0;
   const terms=metrics.slice(0,1+draw(8)).map(metric=>{
    const operator=(['atLeast','atMost','exactly'] as const)[draw(3)],limit=1+draw(10000);
    const margin=draw(Math.min(limit,100)+1);
    const observed=operator==='exactly'?limit:operator==='atLeast'?limit+margin:limit-margin;
    return {metric,operator,limit,observed:observed as number|null};
   });
   // Keep observations inside the validated population's numeric range.
   for(const t of terms)if(t.observed!>10001)t.observed=10001;
   if(!positive){const t=terms[draw(terms.length)];t.observed=t.operator==='atLeast'?t.limit-1:t.limit+1;}
   if(mode===0)terms[draw(terms.length)].observed=null;
   const test=worldCase({family,terms,disputed:mode===1},split,hash({seed,split,index:tests.length}));
   if(seen.has(test.baseId))continue;
   seen.add(test.baseId);tests.push(test);
  }
  return tests;
 };
 const development=sample(developmentCount,'development'),holdout=sample(holdoutCount,'holdout');
 validateIndependentCorpus(development,holdout);
 return {development,holdout,population:`express-quantitative-v${POPULATION_VERSION}`};
}
