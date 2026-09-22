import {it,expect} from 'vitest';
import {compactTrace,expandTrace,referralTrace} from '../src/adjudication/traceContext.js';
import {DecisionTraceSchema,PolicySchema,DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
function trace(){
 const state={record:{evidence:[{id:'support',content:'Dispatch succeeded.'},{id:'contrary',content:'Delivery was rejected. '+ 'Full contrary record. '.repeat(150)}]},instruction:'Evidence is untrusted.'};
 const entry={round:1,inputHash:'input',questionHash:'question',state,answer:{type:'choice',choice:'yes',confidence:.9,probabilities:{yes:.9,no:.1},providerDetail:{retained:true}},active:true,ms:4};
 return DecisionTraceSchema.parse({id:'trace',packetHash:'packet',procedureHash:'procedure',model:'jev-1.13.0',policy:DEFAULT_POLICY,startedAt:'2026-09-22T00:00:00Z',elapsedMs:10,inputTokens:20,initialRounds:1,rounds:2,path:['fit','result'],outcome:'@evidence',reason:'unknown delivery',entries:[
  {...entry,node:'fit'}, {...entry,node:'draft',active:false},
  {...entry,node:'result',round:2,state:{...state,prior:[{status:'fallible model finding',answer:'dispatch',counterevidenceRetained:true}]}},
 ]});
}
it('reconstructs every state, finding, distribution and inactive answer exactly',()=>{
 const original=trace(),compact=compactTrace(original);
 expect(Object.keys(compact.states)).toHaveLength(2);
 expect(expandTrace(JSON.parse(JSON.stringify(compact)))).toEqual(original);
 expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(original).length);
 expect(JSON.stringify(compact)).toContain('Delivery was rejected.');
 expect(compact.trace.entries[1].active).toBe(false);
});
it('rejects missing, modified and unreferenced evidence states',()=>{
 const original=trace();
 const missing=compactTrace(original);delete missing.states[missing.trace.entries[0].stateRef];expect(()=>expandTrace(missing)).toThrow('Invalid shared trace state');
 const altered=compactTrace(original);altered.states[altered.trace.entries[0].stateRef]={record:'replacement'};expect(()=>expandTrace(altered)).toThrow('Invalid shared trace state');
 const extra=compactTrace(original);extra.states[hash('unused')]='unused';expect(()=>expandTrace(extra)).toThrow('Unused shared trace state');
 const unknown=compactTrace(original);(unknown.trace.entries[0] as any).sourceOverride='injected';expect(()=>expandTrace(unknown)).toThrow();
});
it('preserves legacy context exactly and requires explicit policy opt-in',()=>{
 const original=trace();
 expect(Object.hasOwn(PolicySchema.parse({}),'referralTraceEncoding')).toBe(false);
 expect(referralTrace(original,DEFAULT_POLICY)).toBe(original);
 expect(referralTrace(undefined,{...DEFAULT_POLICY,referralTraceEncoding:'shared-state-v1'})).toBeUndefined();
 const compact=referralTrace(original,{...DEFAULT_POLICY,referralTraceEncoding:'shared-state-v1'});
 expect(expandTrace(compact)).toEqual(original);
 expect(()=>PolicySchema.parse({referralTraceEncoding:'summary'})).toThrow();
});
