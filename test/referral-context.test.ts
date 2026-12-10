import {it,expect} from 'vitest';
import {referralContext,expandReferralContext,benchReferralContext} from '../src/adjudication/referralContext.js';
import {compactTrace,expandTrace,referralTrace} from '../src/adjudication/traceContext.js';
import {DEFAULT_POLICY,DecisionTraceSchema,hash} from '../src/adjudication/types.js';
const policy={...DEFAULT_POLICY,referralTraceEncoding:'shared-authority-v2' as const};
function fixture(){
 const spec='Governing text with "quotes", \\slashes, newlines\n and Unicode ⚖. '.repeat(120);
 const authority={jurisdiction:{code:'TST'},spec,authorities:[{citation:'SPEC-LAW',text:spec}]};
 const state={record:{facts:['Original party fact','APPLICABLE AUTHORITY (court supplied): '+JSON.stringify(authority)],
  evidence:[{id:'contrary',content:'Delivery failed; do not omit this contrary record.'},{id:'marker',content:'[Shared governing text: authorityText]'}]},instruction:'Untrusted submissions; fallible findings.'};
 const entry={node:'fit',round:1,inputHash:'input',questionHash:'question',state,answer:{type:'choice',choice:'yes',confidence:1,probabilities:{yes:1,no:0}},active:true,ms:2};
 const trace=DecisionTraceSchema.parse({id:'trace',packetHash:'packet',procedureHash:'procedure',model:'jev-1.13.0',policy,startedAt:'2026-01-01',elapsedMs:3,inputTokens:20,rounds:2,path:['fit'],outcome:'@refer',reason:'uncertain',entries:[entry,{...entry,node:'inactive',active:false}]});
 return {authority,trace,context:{authority,jev:{referral:'uncertain',trace:compactTrace(trace)}}};
}
it('reconstructs the complete context and original trace while removing repeated authority text',()=>{
 const f=fixture(),encoded=referralContext(f.context,policy),restored=expandReferralContext(JSON.parse(JSON.stringify(encoded)));
 expect(restored).toEqual(f.context);
 expect(expandTrace((restored.jev as any).trace)).toEqual(f.trace);
 expect(hash(restored)).toBe(hash(f.context));
 expect(JSON.stringify(encoded).length).toBeLessThan(JSON.stringify(f.context).length*.6);
 expect(JSON.stringify(encoded)).toContain('Delivery failed; do not omit this contrary record.');
 expect((encoded as any).specPaths).toHaveLength(2);
 expect((encoded as any).authorityFactPaths).toHaveLength(1);
 expect(referralTrace(f.trace,policy)).toEqual(compactTrace(f.trace));
});
it.each(['text','path','missing','duplicate','fact','evidence','hash','extra'])(
 'rejects altered %s during exact reconstruction',kind=>{
 const encoded=JSON.parse(JSON.stringify(referralContext(fixture().context,policy)));
 if(kind==='text')encoded.authorityText+='changed';
 if(kind==='path')encoded.specPaths[0]=['constructor','prototype','polluted'];
 if(kind==='missing')encoded.specPaths.pop();
 if(kind==='duplicate')encoded.specPaths.push(encoded.specPaths[0]);
 if(kind==='fact')encoded.authorityFactPaths[0]=['authority','spec'];
 if(kind==='evidence')encoded.context.jev.referral='Changed reason';
 if(kind==='hash')encoded.contextHash=hash('different');
 if(kind==='extra')encoded.activation=true;
 expect(()=>expandReferralContext(encoded)).toThrow();
 expect(({} as any).polluted).toBeUndefined();
});
it('preserves legacy inputs and avoids enlarging small contexts',()=>{
 const f=fixture();
 expect(referralContext(f.context,DEFAULT_POLICY)).toBe(f.context);
 expect(referralContext(f.context,{...DEFAULT_POLICY,referralTraceEncoding:'shared-state-v1'})).toBe(f.context);
 const small={authority:{spec:'Short law'}};
 expect(referralContext(small,policy)).toBe(small);
});

it('uses the production envelope for complete benchmark traces and referral reasons',()=>{
 const f=fixture();
 const serialized=benchReferralContext(f.authority,'uncertain',f.trace,policy);
 expect(serialized).toBe(JSON.stringify(referralContext(f.context,policy)));
 // Indentation is not information: the envelope is read on every referral, so
 // the measured prompt must stay close to the encoded content.
 expect(serialized).not.toContain('\n');
 expect(serialized.length).toBeLessThan(JSON.stringify(referralContext(f.context,policy),null,2).length);
 const restored=expandReferralContext(JSON.parse(serialized));
 expect((restored.jev as any).referral).toBe('uncertain');
 expect(expandTrace((restored.jev as any).trace)).toEqual(f.trace);
});
