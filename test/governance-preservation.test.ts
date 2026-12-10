import {it,expect} from 'vitest';import fs from 'node:fs';import crypto from 'node:crypto';
import {projectionDocumentsFixture} from './helpers/projection.js';
import {createOriginalArchive} from '../src/publication/projectionArchive.js';
import {createProjectionIdentity} from '../src/publication/projectionIdentity.js';
import {courtFromDocuments,projectCourtDocumentKeys} from '../src/publication/projectionDocuments.js';
import {createMediaCustody,mediaCustodyAssets} from '../src/publication/mediaCustody.js';
import {createOpinionCustody,opinionCustodyAssets} from '../src/publication/opinionCustody.js';
import {verifyPublicationPreservation} from '../src/publication/governancePreservation.js';
import {REQUIRED_CHECKS} from '../src/publication/permit.js';
import {hash} from '../src/adjudication/types.js';
import os from 'node:os';import path from 'node:path';
import {stageCheckerSettings} from '../src/publication/checkerInstallation.js';
import {runGovernancePreservation} from '../src/publication/governanceWorker.js';
const digest=(s:string)=>crypto.createHash('sha256').update(s).digest('hex');
function fixture(withRoles=false){
 const docs:Record<string,string>={...projectionDocumentsFixture()};
 if(withRoles)docs['.justice/judgments/first-instance/2.md']=docs['.justice/judgments/first-instance/2.md'].replace(/payload: ([^\n]+)/,(_,p)=>{
  const value=JSON.parse(Buffer.from(p,'base64').toString());value.execution.packetHash=hash('case');
  return 'payload: '+Buffer.from(JSON.stringify(value)).toString('base64');
 });
 for(const p of ['statutes/08-computer-first-realm.yaml','statutes/09-consolidation-framework.yaml','statutes/10-assented-record-protection.yaml','provenance/founding/COMMENCEMENT-V2-0001.yaml','provenance/founding/COMMENCEMENT-V2-0002.yaml'])docs['archive/v2/lawpack/'+p]='original authority';
 const opinionSelection=[1,2,3].map(n=>{const sourcePath='archive/v2/lawpack/judgments/private-'+n+'-opinion.md';docs[sourcePath]='private opinion '+n;return {id:'OPINION-'+String(n).repeat(64),sourcePath,sha256:digest(docs[sourcePath]),projectedPath:'archive/v2/lawpack/judgments/projected-'+n+'-opinion.md',projectedSha256:digest('projected '+n)};});
 const mediaSelection=[{id:'ACT-1',path:'archive/v1/pdfs/original.pdf'}];docs[mediaSelection[0].path]='%PDF-original';
 const adoption={source:'protected fixture adoption'};
 const charter={year:2026,ordinal:1,kind:'charter',authority:{type:'sovereign'}};
 const instrument={year:2026,ordinal:12,kind:'statute',authority:{type:'derived',parent:{year:2026,ordinal:1}}};
 docs['.justice/book.json']=JSON.stringify([charter,instrument]);
 const grant={version:1,kind:'adopted-publication-competence',citation:{year:2026,ordinal:12},genesis:'sha256:'+digest(docs['law/genesis.md']),instrumentDigest:hash(instrument),adoptionDigest:hash(adoption),organ:'genesis-sovereign',repository:'fixture/repo',refs:['refs/heads/canon'],resolves:'SPEC-LAW publication and public/private boundary deferral',requirements:[...REQUIRED_CHECKS],autonomousCases:true,mayWaiveChecks:false,liftsContainment:false};
 docs['.justice/publication-authority.json']=JSON.stringify(grant);
 const captured=createOriginalArchive(Object.entries(docs).map(([path,text])=>({path,bytes:Buffer.from(text)})),{actor:'test',custodian:'test',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'});
 const identity=createProjectionIdentity(['private:original']);
 const projection={version:1 as const,identity,inventory:captured.inventory};
 const sourceHtml=fs.readFileSync(new URL('./fixtures/media-gazette.html',import.meta.url),'utf8');
 const evidence:any={version:2,authority:{digest:hash(grant),adoption,repository:'fixture/repo',refName:'refs/heads/canon'},archive:captured.archive,archiveDigest:captured.digest,projection,mediaSelection,sourceHtml,opinionSelection};
 if(withRoles){
  const history=createOriginalArchive(captured.archive.files.filter(f=>f.path.startsWith('archive/v2/lawpack/')).map(f=>({path:f.path.replace('archive/v2/lawpack/','lawpack/v2/'),bytes:Buffer.from(f.base64,'base64')})),
   {actor:'fixture',custodian:'fixture',sourceCommit:'b'.repeat(40),createdAt:'2026-01-01T00:00:00.000Z'});
  const courtDocuments=Object.fromEntries(Object.entries(docs).filter(([p])=>p==='.justice/INDEX.md'||p==='.justice/book.json'||p==='law/genesis.md'||p.startsWith('.justice/judgments/')));
  const r=courtFromDocuments(courtDocuments).rulings[1],source={sourceCommit:history.archive.sourceCommit,archiveDigest:history.digest};
  const disposition={...source,citation:r.citation,rulingHash:hash(r),packetHash:hash('case'),rulingVerified:true,independentGovernanceVerified:false,publicationAuthorized:false,
   exhibits:history.inventory.filter(f=>f.path.endsWith('.yaml')).map((f,i)=>({...source,...f,id:'item-'+i,outstandingRequirement:'Private event authentication remains open'}))};
  evidence.version=3;evidence.historicalRoles={version:1,archive:history.archive,inventory:history.inventory,archiveDigest:history.digest,courtDocuments,
   dispositions:[{digest:hash(disposition),document:disposition}]};
 }
 const files=new Map(Object.entries(projectCourtDocumentKeys(docs,identity)).map(([p,t])=>[p,Buffer.from(t)]));
 for(const p of [...mediaSelection.map(e=>e.path),...opinionSelection.map(e=>e.sourcePath)])files.delete(p);
 const assets={...mediaCustodyAssets(createMediaCustody(mediaSelection,captured.archive,captured.inventory,captured.digest,'Codex migration agent'),sourceHtml),...opinionCustodyAssets(createOpinionCustody(opinionSelection,captured.archive,captured.inventory,captured.digest))};
 for(const [p,t] of Object.entries(assets))files.set(p,Buffer.from(t));
 files.set('.justice/projection.json',Buffer.from(JSON.stringify({version:1,archiveDigest:captured.digest,privateArtifactDigest:hash(projection)})));
 return {evidence,files,pin:hash(evidence)};
}
it('combines current court and historical custody checks without granting authority',()=>{
 const f=fixture();expect(verifyPublicationPreservation(f.evidence,f.pin,f.files)).toMatchObject({courtRecords:2,historical:{files:8,withheld:3},assentCertified:false,publicationAuthorized:false});
});
it('runs role bindings only for the explicitly versioned protected bundle and returns no private annotations',()=>{
 const f=fixture(true),r=verifyPublicationPreservation(f.evidence,f.pin,f.files);
 expect(r.historicalRoles).toMatchObject({covered:5,roleMeritsAssessed:false,independentProofVerified:false,independentGovernanceVerified:false});
 expect(JSON.stringify(r)).not.toContain('Private event authentication');
 expect(r.publicationAuthorized).toBe(false);
 const legacy=fixture();expect(verifyPublicationPreservation(legacy.evidence,legacy.pin,legacy.files).historicalRoles).toBeNull();
});
it.each(['missing','court','source','partial','annotation'])('rejects changed protected role evidence: %s',kind=>{
 const f=fixture(true),roles=f.evidence.historicalRoles;
 if(kind==='missing')delete f.evidence.historicalRoles;
 if(kind==='court')roles.courtDocuments['law/genesis.md']+='different';
 if(kind==='source'||kind==='partial'){
  const old=roles.archive,files=old.files.map((v:any)=>({path:v.path,bytes:Buffer.from(v.base64,'base64')}));
  if(kind==='source')files[0].bytes=Buffer.from('different');else files.pop();
  const a=createOriginalArchive(files,{actor:old.actor,custodian:old.custodian,sourceCommit:old.sourceCommit,createdAt:old.createdAt});
  roles.archive=a.archive;roles.inventory=a.inventory;roles.archiveDigest=a.digest;
 }
 if(kind==='annotation')roles.dispositions[0].document.exhibits[0].outstandingRequirement='None';
 // Re-pin the outer fixture to exercise cross-snapshot validation. The changed
 // annotation still cannot pass the original independent disposition digest.
 expect(()=>verifyPublicationPreservation(f.evidence,hash(f.evidence),f.files)).toThrow();
});
it.each([false,true])('stages a private pinned bundle before emitting complete checker settings (roles=%s)',withRoles=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-checker-install-'));
 try{
  const f=fixture(withRoles),source=path.join(dir,'source.json'),stage=path.join(dir,'stage');fs.mkdirSync(stage);
  fs.writeFileSync(source,JSON.stringify(f.evidence),{mode:0o600});
  const prepared=stageCheckerSettings('a'.repeat(40),'sha256:'+'b'.repeat(64),source,f.pin,stage);
  expect(prepared.settings.preservation).toEqual({file:'/etc/vjs-publication/preservation/'+f.pin+'.json',digest:f.pin});
  expect(fs.statSync(prepared.preservation).mode&0o777).toBe(0o600);
  fs.writeFileSync(source,'changed later');
  expect(JSON.parse(fs.readFileSync(prepared.preservation,'utf8'))).toEqual(f.evidence);
  expect(JSON.parse(fs.readFileSync(prepared.config,'utf8'))).toEqual(prepared.settings);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
it('runs version-three binding verification through the worker filesystem entry point',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-role-worker-'));
 try{
  const f=fixture(true),candidate=path.join(dir,'candidate'),evidence=path.join(dir,'private.json');
  for(const [name,bytes] of f.files){const p=path.join(candidate,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,bytes);}
  fs.writeFileSync(evidence,JSON.stringify(f.evidence),{mode:0o600});
  expect(runGovernancePreservation(candidate,evidence,f.pin)).toMatchObject({historicalRoles:{covered:5},publicationAuthorized:false});
  expect(()=>runGovernancePreservation(candidate,evidence,'f'.repeat(64))).toThrow();
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
it.each(['missing','tampered','public','symlink','schema'])('does not emit checker settings for %s preservation input',change=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-checker-install-'));
 try{
  const f=fixture(),source=path.join(dir,'source.json'),stage=path.join(dir,'stage');fs.mkdirSync(stage);
  fs.writeFileSync(source,JSON.stringify(f.evidence),{mode:0o600});let pin=f.pin;
  if(change==='missing')fs.rmSync(source);
  if(change==='tampered')fs.writeFileSync(source,'{}');
  if(change==='public')fs.chmodSync(source,0o644);
  if(change==='symlink'){fs.renameSync(source,source+'.original');fs.symlinkSync(source+'.original',source);}
  if(change==='schema'){fs.writeFileSync(source,'{}');pin=hash({});}
  expect(()=>stageCheckerSettings('a'.repeat(40),'sha256:'+'b'.repeat(64),source,pin,stage)).toThrow();
  expect(fs.existsSync(path.join(stage,'checker.json'))).toBe(false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
it.each(['bundle drift','public pins','court holding','private runtime','historical omission','media notice','opinion notice','changed public grant','missing public grant','wrong adoption','wrong repository','wrong ref','wrong authority pin'])('rejects incomplete preservation: %s',change=>{
 const f=fixture();
 if(change==='changed public grant')f.files.set('.justice/publication-authority.json',Buffer.from('{}'));
 if(change==='missing public grant')f.files.delete('.justice/publication-authority.json');
 if(change==='wrong adoption')f.evidence.authority.adoption.source='changed';
 if(change==='wrong repository')f.evidence.authority.repository='other/repo';
 if(change==='wrong ref')f.evidence.authority.refName='refs/heads/other';
 if(change==='wrong authority pin')f.evidence.authority.digest='f'.repeat(64);
 if(change.startsWith('wrong '))f.pin=hash(f.evidence);
 if(change==='bundle drift')f.evidence.sourceHtml+='changed';
 if(change==='public pins')f.files.set('.justice/projection.json',Buffer.from('{}'));
 if(change==='court holding'){const p='.justice/judgments/first-instance/2.md';f.files.set(p,Buffer.from(f.files.get(p)!.toString().replace('Actual holding','Different holding')));}
 if(change==='private runtime')f.files.set('.court/packet.json',Buffer.from('{}'));
 if(change==='historical omission')f.files.delete('archive/v2/lawpack/statutes/08-computer-first-realm.yaml');
 if(change==='media notice')f.files.delete('archive/v1/custody/ACT-1.html');
 if(change==='opinion notice')f.files.delete('archive/v2/custody/'+f.evidence.opinionSelection[0].id+'.md');
 expect(()=>verifyPublicationPreservation(f.evidence,f.pin,f.files)).toThrow();
});
