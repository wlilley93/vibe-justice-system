import {it,expect} from 'vitest';
import {finiteErrorUpperBound,uniformSampleIds} from '../src/adjudication/finiteSampling.js';
import {hash} from '../src/adjudication/types.js';
const choose=(n:number,k:number)=>{if(k<0||k>n)return 0;let x=1;for(let i=1;i<=k;i++)x=x*(n-i+1)/i;return x;};
it('has at least the stated coverage against exact hypergeometric distributions',()=>{
 // Enumerate distributions, not random test runs. This also covers sampling
 // most/all of the population and extremely imbalanced error rates.
 for(let N=2;N<=28;N++)for(let n=1;n<=N;n++)for(let K=0;K<=N;K++){
  let miss=0;
  for(let k=0;k<=n;k++)if(finiteErrorUpperBound(k,n)+1e-12<K/N)
   miss+=choose(K,k)*choose(N-K,n-k)/choose(N,n);
  expect(miss).toBeLessThanOrEqual(.05+1e-12);
 }
});
it('retains the 299 zero-error threshold and becomes stricter when errors occur',()=>{
 expect(finiteErrorUpperBound(0,298)).toBeGreaterThan(.01);
 expect(finiteErrorUpperBound(0,299)).toBeLessThan(.01);
 expect(finiteErrorUpperBound(1,299)).toBeGreaterThan(finiteErrorUpperBound(0,299));
 expect(finiteErrorUpperBound(1,1000)).toBeLessThan(.01);
 expect(finiteErrorUpperBound(0,0)).toBe(1);expect(finiteErrorUpperBound(10,10)).toBe(1);
 expect(finiteErrorUpperBound(0,1000,.01)).toBeGreaterThan(finiteErrorUpperBound(0,1000,.05));
});
it.each([[-1,10,.05],[11,10,.05],[.5,10,.05],[0,1.5,.05],[0,10,0],[0,10,1],[0,10,NaN]])('rejects invalid bound inputs %j',(...args)=>{
 expect(()=>finiteErrorUpperBound(args[0],args[1],args[2])).toThrow();
});
it('replays a uniform frame selection independently of input order with no duplicates',()=>{
 const ids=Array.from({length:100},(_,i)=>hash(i)),seed=hash('seed');
 const a=uniformSampleIds(ids,35,seed);
 expect(a).toHaveLength(35);expect(new Set(a).size).toBe(35);
 expect(uniformSampleIds([...ids].reverse(),35,seed)).toEqual(a);
 expect(uniformSampleIds(ids,100,seed).slice(0,35)).toEqual(a);
 expect(new Set(uniformSampleIds(ids,100,seed))).toEqual(new Set(ids));
 expect(uniformSampleIds(ids,0,seed)).toEqual([]);
 expect(uniformSampleIds(ids,35,hash('different'))).not.toEqual(a);
});
it('rejects duplicate identities and invalid sampling requests',()=>{
 expect(()=>uniformSampleIds(['one','one'],1,hash('seed'))).toThrow('unique');
 expect(()=>uniformSampleIds(['one'],2,hash('seed'))).toThrow();
 expect(()=>uniformSampleIds(['one'],1,'unfrozen')).toThrow();
});
