import {it,expect} from 'vitest';
import {projectionDocumentsFixture} from './helpers/projection.js';
import {createOriginalArchive} from '../src/publication/projectionArchive.js';
import {courtFromDocuments} from '../src/publication/projectionDocuments.js';
import {auditHistoricalRoleBindings} from '../src/publication/historicalRoleBindings.js';
import {hash} from '../src/adjudication/types.js';

function fixture(){
 const a=createOriginalArchive([1,2].map(n=>({path:`lawpack/v2/provenance/founding/COMMENCEMENT-V2-000${n}.yaml`,bytes:Buffer.from(`id: C${n}\n`)})),
  {actor:'fixture',custodian:'fixture',sourceCommit:'a'.repeat(40),createdAt:'2026-01-01T00:00:00.000Z'});
 const courtDocuments:Record<string,string>=projectionDocumentsFixture(),name='.justice/judgments/first-instance/2.md',packetHash=hash('packet');
 courtDocuments[name]=courtDocuments[name].replace(/payload: ([^\n]+)/,(_,p)=>{
  const payload=JSON.parse(Buffer.from(p,'base64').toString());payload.execution.packetHash=packetHash;
  return 'payload: '+Buffer.from(JSON.stringify(payload)).toString('base64');
 });
 const ruling=courtFromDocuments(courtDocuments).rulings[1];
 const source={sourceCommit:a.archive.sourceCommit,archiveDigest:a.digest};
 const document={...source,citation:ruling.citation,rulingHash:hash(ruling),packetHash,
  exhibits:a.inventory.map((f,i)=>({...source,...f,id:'record-'+i,role:'evidence',outstandingRequirement:'Authenticate the original event'})),
  basisFiles:a.inventory,qualification:'No certification of assent',rulingVerified:true,independentGovernanceVerified:false,publicationAuthorized:false};
 return {version:1 as const,archive:a.archive,inventory:a.inventory,archiveDigest:a.digest,courtDocuments,
  dispositions:[{digest:hash(document),document}]};
}
it('binds complete unresolved coverage to unchanged source and filed rulings without granting clearance',()=>{
 const b=fixture(),r=auditHistoricalRoleBindings(b,hash(b));
 expect(r.covered).toBe(2);
 expect(r.bindings[0].recordedExhibit.outstandingRequirement).toBe('Authenticate the original event');
 expect(r.bindings[0].recordedGroup).toEqual(b.dispositions[0].document);
 expect(r).toMatchObject({roleMeritsAssessed:false,independentProofVerified:false,assentCertified:false,
  commencementCertified:false,independentGovernanceVerified:false,publicationAuthorized:false});
});
it('accepts grouped records without dropping group conditions',()=>{
 const b:any=fixture(),d=b.dispositions[0].document;
 b.dispositions[0].document={groups:[d],rulingVerified:true,independentGovernanceVerified:false,publicationAuthorized:false};
 b.dispositions[0].digest=hash(b.dispositions[0].document);
 expect(auditHistoricalRoleBindings(b,hash(b)).bindings[0].recordedGroup).toEqual(d);
});
it('rejects a changed bundle even when the attacker repins its inner disposition',()=>{
 const b=fixture(),pin=hash(b);b.dispositions[0].document.exhibits[0].outstandingRequirement='None';
 b.dispositions[0].digest=hash(b.dispositions[0].document);
 expect(()=>auditHistoricalRoleBindings(b,pin)).toThrow('Protected role evidence changed');
});
it.each(['omitted','duplicate','extra','source','basis','exhibit','packet','ruling','status','document','clearance','visible'])
 ('rejects inconsistent pinned evidence: %s',kind=>{
  const b:any=fixture(),d=b.dispositions[0].document;
  if(kind==='omitted')d.exhibits.pop();
  if(kind==='duplicate')d.exhibits.push(d.exhibits[0]);
  if(kind==='extra')d.exhibits[0].path='unreviewed.yaml';
  if(kind==='source')d.sourceCommit='b'.repeat(40);
  if(kind==='basis')d.basisFiles[0].sha256='b'.repeat(64);
  if(kind==='exhibit')d.exhibits[0].sha256='b'.repeat(64);
  if(kind==='packet')d.packetHash='b'.repeat(64);
  if(kind==='ruling')d.rulingHash='b'.repeat(64);
  if(kind==='status'){
   b.courtDocuments['.justice/judgments/first-instance/2.md']=b.courtDocuments['.justice/judgments/first-instance/2.md'].replace('status: standing','status: overturned');
   d.rulingHash=hash(courtFromDocuments(b.courtDocuments).rulings[1]);
  }
  if(kind==='clearance')d.publicationAuthorized=true;
  if(kind==='visible')b.courtDocuments['.justice/judgments/first-instance/2.md']=b.courtDocuments['.justice/judgments/first-instance/2.md'].replace('Actual holding','Forged holding');
  b.dispositions[0].digest=kind==='document'?'b'.repeat(64):hash(d);
  expect(()=>auditHistoricalRoleBindings(b,hash(b))).toThrow();
 });
