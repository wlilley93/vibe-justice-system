import {it,expect} from 'vitest';
import {createOriginalArchive} from '../src/publication/projectionArchive.js';
import {auditHistoricalAssentResolution} from '../src/publication/historicalAssent.js';
const root='lawpack/v2/';
function fixture(extra:Record<string,string>={}){
 const files={
  [root+'provenance/founding/COMMENCEMENT-V2-0001.yaml']:'id: FOUNDATION-1\n',
  [root+'provenance/founding/COMMENCEMENT-V2-0002.yaml']:'id: FOUNDATION-2\n',
  [root+'provenance/assent/event.yaml']:'id: EVENT\nrecord: ACT-NAMED\ndigest: sha256:known\n',
  [root+'statutes/named.yaml']:'id: ACT-NAMED\nassent_source: sovereign_assent\n',
  [root+'statutes/committed.yaml']:'id: ACT-OTHER\nassent_source: sovereign_assent\n',
  [root+'regulations/committed.yaml']:'assent_source: standing_bounded_assent\n',
  [root+'statutes/pinned.yaml']:'assent_source: sovereign_assent\nassent_instrument_digest: sha256:known\n',
  [root+'statutes/bad-pin.yaml']:'assent_source: sovereign_assent\nassent_instrument_digest: sha256:unknown\n',
  [root+'statutes/pending.yaml']:'assent_source: pending_sovereign_assent\n',
  '.vjs/orders/order.yaml':'assent_source: standing_bounded_assent\n',
  '.vjs/court/record.json':'{"assent_source":"sovereign_assent"}',
  ...extra,
 };
 return createOriginalArchive(Object.entries(files).map(([path,text])=>({path,bytes:Buffer.from(text)})),{actor:'fixture',custodian:'fixture',sourceCommit:'a'.repeat(40),createdAt:'2026-01-01T00:00:00.000Z'});
}
it('resolves committed historical claims, retaining explicit unresolved declarations and all governed roots',()=>{
 const f=fixture(),r=auditHistoricalAssentResolution(f.archive,f.inventory,f.digest),find=(p:string)=>r.records.find(x=>x.path===p)!;
 expect(find(root+'statutes/named.yaml')).toMatchObject({resolved:true,basis:'named-assent-event'});
 expect(find(root+'statutes/committed.yaml')).toMatchObject({resolved:true,basis:'established-at-reviewed-v2-head'});
 expect(find(root+'statutes/pinned.yaml')).toMatchObject({resolved:true,basis:'pinned-assent-event'});
 expect(find(root+'statutes/bad-pin.yaml')).toMatchObject({resolved:false,basis:'unresolved-explicit-digest'});
 expect(find(root+'statutes/pending.yaml').resolved).toBe(false);
 expect(find('.vjs/orders/order.yaml').resolved).toBe(true);expect(find('.vjs/court/record.json').resolved).toBe(false);
 expect(r).toMatchObject({constitutiveValidityAssessed:false,assentCertified:false,publicationAuthorized:false});
});
it('does not let a prose declaration, a partial token or a nested provenance file become a witness',()=>{
 const f=fixture({[root+'statutes/prose.yaml']:'notes: |\n  assent_source: sovereign_assent\n',[root+'statutes/partial.yaml']:'id: ACT-NAME\nassent_source: sovereign_assent\n',[root+'provenance/assent/nested/fake.yaml']:'record: ACT-OTHER\ndigest: sha256:unknown\n'});
 const r=auditHistoricalAssentResolution(f.archive,f.inventory,f.digest);
 expect(r.records.find(x=>x.path.endsWith('/prose.yaml'))!.resolved).toBe(false);
 expect(r.records.find(x=>x.path.endsWith('/partial.yaml'))!.basis).toBe('established-at-reviewed-v2-head');
 expect(r.records.find(x=>x.path.endsWith('/bad-pin.yaml'))!.resolved).toBe(false);
});
it('preserves historical first-field semantics while reporting duplicate declarations',()=>{
 const f=fixture({[root+'statutes/duplicate.yaml']:'assent_source: sovereign_assent\nassent_source: invalid\n'});
 const r=auditHistoricalAssentResolution(f.archive,f.inventory,f.digest);
 expect(r.records.find(x=>x.path.endsWith('/duplicate.yaml'))).toMatchObject({resolved:true,duplicateFields:['assent_source']});
});
it('retains the archived resolver digest segment and overlapping token semantics',()=>{
 const f=fixture({[root+'provenance/assent/edge.yaml']:'record: xa:a:a\ndigest: sha256:segment digest: ignored\n',
  [root+'statutes/edge.yaml']:'id: a:a\nassent_source: sovereign_assent\n',
  [root+'statutes/segment.yaml']:'assent_source: sovereign_assent\nassent_instrument_digest: sha256:segment\n'});
 const r=auditHistoricalAssentResolution(f.archive,f.inventory,f.digest);
 expect(r.records.find(x=>x.path.endsWith('/statutes/edge.yaml'))!.basis).toBe('named-assent-event');
 expect(r.records.find(x=>x.path.endsWith('/statutes/segment.yaml'))!.basis).toBe('pinned-assent-event');
});
it.each(['bytes','omission','addition','pin','foundation'])('rejects untrusted historical evidence: %s',change=>{
 const f=fixture(),a=structuredClone(f.archive);let digest=f.digest,inventory=f.inventory;
 if(change==='bytes')a.files[0].base64=Buffer.from('forged').toString('base64');
 if(change==='omission')a.files.pop();
 if(change==='addition')a.files.push({...a.files[0],path:root+'orders/forged.yaml'});
 if(change==='pin')digest='b'.repeat(64);
 if(change==='foundation'){
  const changed=createOriginalArchive(a.files.filter(x=>!x.path.endsWith('COMMENCEMENT-V2-0001.yaml')).map(x=>({path:x.path,bytes:Buffer.from(x.base64,'base64')})),{actor:a.actor,custodian:a.custodian,sourceCommit:a.sourceCommit,createdAt:a.createdAt});
  Object.assign(a,changed.archive);digest=changed.digest;inventory=changed.inventory;
 }
 expect(()=>auditHistoricalAssentResolution(a,inventory,digest)).toThrow();
});
