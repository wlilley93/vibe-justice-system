import {it,expect} from 'vitest';
import {createProjectionIdentity,validateProjectionIdentity,projectionKeyResolver} from '../src/publication/projectionIdentity.js';
const a='vjs-private-key:'+'a'.repeat(64),b='vjs-private-key:'+'b'.repeat(64);
const identity=()=>({version:1 as const,entries:[{original:'private:Alpha',label:a},{original:'private:alpha',label:b}]});
it('preserves exact case-sensitive identities and repeated historical keys',()=>{
 const source=['private:Alpha','private:alpha','private:Alpha'],publicKeys=[a,b,a];
 const resolver=projectionKeyResolver(source,publicKeys,identity());
 expect(resolver.resolve('private:Alpha')).toBe(a);expect(resolver.resolve('private:alpha')).toBe(b);
 expect(resolver.resolve(a)).toBe(a);expect(resolver.originalKey(a)).toBe('private:Alpha');
 expect(resolver.resolve('private:ALPHA')).toBeNull();expect(resolver.resolve('new question')).toBeNull();
});
it.each(['missing preimage','missing original','duplicate original','duplicate label','foreign original','unused label','collision'])(
 'rejects incomplete or ambiguous identity evidence: %s',change=>{
 const source=['private:Alpha','private:alpha'],published=[a,b],map=identity();
 if(change==='missing preimage')published.push('vjs-private-key:'+'c'.repeat(64));
 if(change==='missing original')map.entries.pop();
 if(change==='duplicate original')map.entries[1].original=map.entries[0].original;
 if(change==='duplicate label')map.entries[1].label=map.entries[0].label;
 if(change==='foreign original')map.entries[1].original='absent';
 if(change==='unused label')published.pop();
 if(change==='collision'){source[1]=a;map.entries[1].original=a;}
 expect(()=>projectionKeyResolver(source,published,map)).toThrow();
});
it('requires every public label to have a preimage before allowing any lookup',()=>{
 expect(()=>projectionKeyResolver(['private:Alpha'],[a,b],{version:1,entries:[{original:'private:Alpha',label:a}]})).toThrow('no preimage');
});
it('creates a complete private map without normalizing keys or modifying the source',()=>{
 const keys=['é','e\u0301','duplicate','duplicate'],before=[...keys];
 const one=createProjectionIdentity(keys),two=createProjectionIdentity(keys);
 expect(keys).toEqual(before);expect(one.entries).toHaveLength(3);
 expect(one.entries.map(e=>e.label)).not.toEqual(two.entries.map(e=>e.label));
 const labels=one.entries.map(e=>e.label),resolver=projectionKeyResolver(keys,labels,one);
 for(const key of keys)expect(resolver.originalKey(resolver.publicKey(key)!)).toBe(key);
 expect(validateProjectionIdentity(keys,labels,one)).toEqual(one);
});
it('retains the same standing citation when source keys are projected across supersession',()=>{
 const records=[{key:'private:Alpha',citation:'[2026] TST 1',standing:false},{key:'private:alpha',citation:'[2026] TST 2',standing:true},{key:'private:Alpha',citation:'[2026] TST 3',standing:true}];
 const map=createProjectionIdentity(records.map(r=>r.key)),labels=map.entries.map(e=>e.label);
 const resolver=projectionKeyResolver(records.map(r=>r.key),labels,map);
 const projected=records.map(r=>({...r,key:resolver.publicKey(r.key)!}));
 for(const original of ['private:Alpha','private:alpha']){
  const source=records.filter(r=>r.key===original&&r.standing).at(-1);
  const found=projected.filter(r=>r.key===resolver.resolve(original)&&r.standing).at(-1);
  expect(found?.citation).toBe(source?.citation);
 }
});
