import {hash} from './types.js';

/** A conservative one-sided bound for Bernoulli errors in a simple random
 * sample without replacement from a fixed finite population. Hoeffding's
 * convex-order reduction permits the Bernoulli Chernoff bound exp(-n KL(q,p)).
 * Requires a frozen population and uniform selection, not weighted rejection
 * sampling. Source and inference scope: EVALUATION.md. */
export function finiteErrorUpperBound(errors:number,n:number,alpha=.05):number{
 if(!Number.isSafeInteger(n)||!Number.isSafeInteger(errors)||n<0||errors<0||errors>n||!Number.isFinite(alpha)||alpha<=0||alpha>=1)
  throw new Error('Invalid finite-population counts or confidence');
 if(n===0||errors===n)return 1;
 if(errors===0)return -Math.expm1(Math.log(alpha)/n);
 const q=errors/n,target=-Math.log(alpha)/n;
 const divergence=(p:number)=>q*Math.log(q/p)+(1-q)*(Math.log1p(-q)-Math.log1p(-p));
 let low=q,high=1;
 for(let i=0;i<80;i++){
  const mid=(low+high)/2;
  if(divergence(mid)<target)low=mid;else high=mid;
 }
 return high;
}

/** Deterministic replay of a uniformly shuffled frozen frame. The caller must
 * generate and freeze the random seed before seeing model outcomes. Rejection
 * removes modulo bias; input order and outcome labels never affect selection. */
export function uniformSampleIds(input:readonly string[],count:number,seed:string):string[]{
 if(!Number.isSafeInteger(count)||count<0||count>input.length||!/^[a-f0-9]{64}$/.test(seed))throw new Error('Invalid uniform sample specification');
 if(input.some(id=>typeof id!=='string'||!id.length)||new Set(input).size!==input.length)throw new Error('Frame identities must be unique');
 const ids=[...input].sort();let counter=0;
 const space=1n<<256n;
 const draw=(n:number)=>{
  const modulus=BigInt(n),limit=space-space%modulus;
  for(;;){const word=BigInt('0x'+hash({method:'uniform-frame-v1',seed,counter:counter++}));if(word<limit)return Number(word%modulus);}
 };
 for(let i=0;i<count;i++){const j=i+draw(ids.length-i);[ids[i],ids[j]]=[ids[j],ids[i]];}
 return ids.slice(0,count);
}
