import {beforeAll,beforeEach,afterAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {root,setRoot} from '../src/paths.js';
import {protectedCourtAdapter,publicationQuestionKey} from '../src/publication/courtAdapter.js';
import type {Update} from '../src/publication/permit.js';
import crypto from 'node:crypto';
import {ConfigSchema,policyDigest,digestOf,REQUIRED_CHECKS} from '../src/publication/permit.js';
import {installationDigest} from '../src/publication/installation.js';
import {adjudicatePublication} from '../src/publication/adjudicate.js';
import {produceCourtReceipt} from '../src/publication/receipts.js';
const repository=process.cwd(),available=spawnSync('lake',['--version'],{cwd:path.join(repository,'lean')}).status===0;
if(process.env.VJS_REQUIRE_PUBLICATION_TESTS==='1'&&!available)throw new Error('Court adapter tests require Lean');
let dir:string,oldRoot:string,book:any[],citation:string,authorityPin:string;
import {genesisDigest} from '../src/kernel/book.js';
import {verifyPublicationAuthority} from '../src/publication/authority.js';
const update:Update={repository:'fixture/repo',refName:'refs/heads/canon',base:'a'.repeat(40),head:'b'.repeat(40),tree:'c'.repeat(40),policy:'d'.repeat(64),verifier:'e'.repeat(64)};
const judgment='judgments/first-instance/999-publication.md';
function writeRuling(publication:any={update,decision:'permit'},status='standing'){
 const payload=Buffer.from(JSON.stringify({question:'Publish?',facts:'fixture',ruling:'Fixture only',reasoning:'fixture',lawApplied:[],execution:{publication}})).toString('base64');
 fs.writeFileSync(path.join(dir,'.justice',judgment),`---\ncitation: "${citation}"\ncourt: first-instance\nquestionKey: "${publicationQuestionKey(update)}"\ncaseId: fixture\ndate: 2026-09-22\nstatus: ${status}\npayload: ${payload}\n---\n`);
}
describe.skipIf(!available)('protected court record adapter',()=>{
 beforeAll(()=>{
  oldRoot=root();dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-court-adapter-'));
  fs.mkdirSync(path.join(dir,'.justice','judgments','first-instance'),{recursive:true});
  fs.mkdirSync(path.join(dir,'law'));
  fs.copyFileSync(path.join(repository,'law','genesis.md'),path.join(dir,'law','genesis.md'));
  fs.copyFileSync(path.join(repository,'vjs.config.json'),path.join(dir,'vjs.config.json'));
  fs.copyFileSync(path.join(repository,'.justice','SPEC-LAW.md'),path.join(dir,'.justice','SPEC-LAW.md'));
  fs.cpSync(path.join(repository,'lean'),path.join(dir,'lean'),{recursive:true,filter:p=>!p.includes('/.lake')});
  fs.mkdirSync(path.join(dir,'lean','.lake'));
  fs.symlinkSync(path.join(repository,'lean','.lake','packages'),path.join(dir,'lean','.lake','packages'));
  fs.cpSync(path.join(repository,'lean','.lake','build'),path.join(dir,'lean','.lake','build'),{recursive:true});
  book=JSON.parse(fs.readFileSync(path.join(repository,'.justice','book.json'),'utf8'));
  const ruling=book.find(e=>e.kind==='ruling'&&!book.some(other=>(other.supersedes ?? []).some(c=>c.year===e.year&&c.ordinal===e.ordinal)));
  citation=`[${ruling.year}] VJS ${ruling.ordinal}`;
 });
 beforeEach(()=>{
  setRoot(dir);
  fs.writeFileSync(path.join(dir,'.justice','book.json'),JSON.stringify(book));
  fs.writeFileSync(path.join(dir,'.justice','INDEX.md'),`| ${citation} | first-instance | ${publicationQuestionKey(update)} | ${judgment} |\n`);
  fs.copyFileSync(path.join(repository,'lean','Vjs','Book.lean'),path.join(dir,'lean','Vjs','Book.lean'));
  const adoption={fixture:true,proposal:'fixture publication competence'};
  const instrument=book.find(e=>e.kind==='statute'&&e.authority.type==='derived'&&e.authority.parent.ordinal===1);
  const grant={version:1,kind:'adopted-publication-competence',citation:{year:instrument.year,ordinal:instrument.ordinal},
   genesis:genesisDigest(),instrumentDigest:digestOf(instrument),adoptionDigest:digestOf(adoption),organ:'genesis-sovereign',
   repository:update.repository,refs:[update.refName],resolves:'SPEC-LAW publication and public/private boundary deferral',
   requirements:[...REQUIRED_CHECKS],autonomousCases:true,mayWaiveChecks:false,liftsContainment:false};
  fs.mkdirSync(path.join(dir,'.court'),{recursive:true});
  fs.writeFileSync(path.join(dir,'.court','publication-adoption.json'),JSON.stringify(adoption));
  fs.writeFileSync(path.join(dir,'.justice','publication-authority.json'),JSON.stringify(grant));
  authorityPin=digestOf(grant);
  writeRuling();
 });
 afterAll(()=>{setRoot(oldRoot);fs.rmSync(dir,{recursive:true,force:true});});
 it('replays real Lean proofs and supplies evidence while holding the court lock',async()=>{
  const result=await protectedCourtAdapter(dir,authorityPin).withVerifiedFiling(update,filing=>{
   expect(fs.existsSync(path.join(dir,'.court-lock'))).toBe(true);
   expect(filing.citation).toBe(citation);expect(filing.proofDigest).toMatch(/^[a-f0-9]{64}$/);return 'observed';
  });
  expect(result).toBe('observed');expect(fs.existsSync(path.join(dir,'.court-lock'))).toBe(false);
 },120000);
 it.each(['prose-only','negative','different-update','overturned'])('rejects %s judgments',async kind=>{
  if(kind==='prose-only')writeRuling(null);
  if(kind==='negative')writeRuling({update,decision:'deny'});
  if(kind==='different-update')writeRuling({update:{...update,head:'f'.repeat(40)},decision:'permit'});
  if(kind==='overturned')writeRuling(undefined,'overturned:other');
  await expect(protectedCourtAdapter(dir,authorityPin).withVerifiedFiling(update,()=>{throw new Error('must not reach signing');})).rejects.not.toThrow('must not reach signing');
 });
 it('rejects ledger/proof drift before signing',async()=>{
  fs.appendFileSync(path.join(dir,'lean','Vjs','Book.lean'),'\n-- drift\n');
  await expect(protectedCourtAdapter(dir,authorityPin).withVerifiedFiling(update,()=>true)).rejects.toThrow('does not match');
 });
 it('does not produce a receipt when Lean is unavailable',async()=>{
  const previous=process.env.PATH;process.env.PATH='/nonexistent-vjs-toolchain';
  try{await expect(protectedCourtAdapter(dir,authorityPin).withVerifiedFiling(update,()=>true)).rejects.toThrow();}
  finally{process.env.PATH=previous;}
 });
 it('rejects duplicate standing records and wrong jurisdiction',async()=>{
  fs.appendFileSync(path.join(dir,'.justice','INDEX.md'),fs.readFileSync(path.join(dir,'.justice','INDEX.md')));
  await expect(protectedCourtAdapter(dir,authorityPin).withVerifiedFiling(update,()=>true)).rejects.toThrow('One standing');
  await expect(protectedCourtAdapter(repository).withVerifiedFiling(update,()=>true)).rejects.toThrow('Unexpected');
 });
 function workflowSettings(){
  const keys=Object.fromEntries(['issuer','court','checks'].map(id=>[id,crypto.generateKeyPairSync('ed25519')]));
  const policy=ConfigSchema.parse({repository:update.repository,protectedRefs:[update.refName],authority:authorityPin,policy:'a'.repeat(64),verifier:installationDigest(path.join(dir,'lean')),leanDirectory:path.join(dir,'lean'),stateDirectory:path.join(dir,'state'),keys:Object.entries(keys).map(([id,k])=>({id,pem:k.publicKey.export({type:'spki',format:'pem'}).toString(),roles:[id]}))});
  policy.policy=policyDigest(policy);
  const bench={...JSON.parse(fs.readFileSync(path.join(dir,'vjs.config.json'),'utf8')),provider:'api',maxJsonRepairs:0};
  return {settings:{jurisdiction:dir,policy,bench},proposed:{...update,policy:policy.policy,verifier:policy.verifier},keys};
 }
 const packet={schemaVersion:1,question:'May this publish?',actor:'submitting-agent',facts:['fixture evidence'],matter:'fixture',authorityRefs:['SPEC-LAW']};
 it('files a typed permission with real Lean and yields a signed court receipt; exact retry invokes no model',async()=>{
  const {settings,proposed,keys}=workflowSettings();let calls=0;
  const provider={async complete(){calls++;return JSON.stringify({decision:'permit',reasoning:'Fixture permission',lawApplied:['SPEC-LAW']});}};
  const result=await adjudicatePublication(settings,proposed,packet,provider);
  expect(result.status).toBe('resolved');expect(calls).toBe(1);
  const receipt=await produceCourtReceipt(settings.policy,proposed,protectedCourtAdapter(dir,authorityPin),{keyId:'court',privateKey:keys.court.privateKey.export({type:'pkcs8',format:'pem'}).toString()});
  expect(receipt.payload.update).toEqual(proposed);
  expect((await adjudicatePublication(settings,proposed,packet,provider)).status).toBe('resolved');expect(calls).toBe(1);
  expect((await adjudicatePublication(settings,proposed,{...packet,facts:['changed inputs']},provider)).status).toBe('pending');expect(calls).toBe(1);
 },120000);
 it('files a typed denial but cannot produce a permission receipt',async()=>{
  const {settings,proposed}=workflowSettings();
  const result=await adjudicatePublication(settings,proposed,packet,{async complete(){return JSON.stringify({decision:'deny',reasoning:'Fixture denial',lawApplied:['SPEC-LAW']});}});
  expect(result.status).toBe('resolved');
  await expect(protectedCourtAdapter(dir,authorityPin).withVerifiedFiling(proposed,()=>true)).rejects.toThrow('denied');
 },120000);
 it.each(['pending','malformed','provider-error','kernel-error'])('leaves %s cases pending without a new ruling',async mode=>{
  const {settings,proposed}=workflowSettings();const before=fs.readFileSync(path.join(dir,'.justice','book.json'),'utf8');
  const previous=process.env.PATH;
  try{
   const result=await adjudicatePublication(settings,proposed,packet,{async complete(){
    if(mode==='provider-error')throw new Error('fixture unavailable');
    if(mode==='kernel-error')process.env.PATH='/nonexistent-vjs-toolchain';
    if(mode==='malformed')return '{}';
    return JSON.stringify({decision:mode==='pending'?'pending':'permit',reasoning:'fixture',lawApplied:['SPEC-LAW']});
   }});
   expect(result.status).toBe('pending');expect(fs.readFileSync(path.join(dir,'.justice','book.json'),'utf8')).toBe(before);
  }finally{process.env.PATH=previous;}
 },120000);

 it.each(['missing-pin','missing-adoption','wrong-repository','wrong-ref','changed-adoption','changed-instrument','superseded','waived-check'])('rejects %s competence before signing',async mode=>{
  let proposed=update,pin=authorityPin;
  if(mode==='missing-pin')pin='';
  if(mode==='missing-adoption')fs.rmSync(path.join(dir,'.court','publication-adoption.json'));
  if(mode==='changed-adoption')fs.writeFileSync(path.join(dir,'.court','publication-adoption.json'),'{}');
  if(mode==='wrong-repository')proposed={...update,repository:'other/repo'};
  if(mode==='wrong-ref')proposed={...update,refName:'refs/heads/other'};
  const grant=JSON.parse(fs.readFileSync(path.join(dir,'.justice','publication-authority.json'),'utf8'));
  if(mode==='changed-instrument'||mode==='superseded'){
   const changed=structuredClone(book),instrument=changed.find(e=>e.year===grant.citation.year&&e.ordinal===grant.citation.ordinal);
   if(mode==='changed-instrument')instrument.summary+=' drift';
   else changed.unshift({...instrument,ordinal:999,slug:'supersedingFixture',supersedes:[grant.citation]});
   fs.writeFileSync(path.join(dir,'.justice','book.json'),JSON.stringify(changed));
  }
  if(mode==='waived-check'){
   grant.mayWaiveChecks=true;pin=digestOf(grant);
   fs.writeFileSync(path.join(dir,'.justice','publication-authority.json'),JSON.stringify(grant));
  }
  expect(()=>verifyPublicationAuthority(proposed,pin)).toThrow();
  let called=false;
  await expect(protectedCourtAdapter(dir,pin).withVerifiedFiling(proposed,()=>{called=true;})).rejects.toThrow();
  expect(called).toBe(false);
 });
 it('does not invoke the bench or reuse a ruling without pinned competence',async()=>{
  const {settings,proposed}=workflowSettings();let calls=0;
  delete settings.policy.authority;settings.policy.policy=policyDigest(settings.policy);
  const result=await adjudicatePublication(settings,{...proposed,policy:settings.policy.policy},packet,{async complete(){calls++;return '{}';}});
  expect(result.status).toBe('pending');expect(calls).toBe(0);
 });
 it('returns the JSON pending envelope and exit 8 if service configuration is unavailable',()=>{
  const result=spawnSync(process.execPath,[path.join(repository,'dist','publication','cli.js'),'adjudicate',path.join(dir,'missing-service.json'),'missing-update.json','missing-packet.json'],{encoding:'utf8'});
  expect(result.status).toBe(8);const envelope=JSON.parse(result.stdout);
  expect(envelope.status).toBe('pending');expect(envelope.exitCode).toBe(8);expect(envelope.result.publicationAuthorized).toBe(false);
 });
 it('rejects mock configuration and policy drift before invoking the bench',async()=>{
  const {settings,proposed}=workflowSettings();let calls=0;
  const provider={async complete(){calls++;throw new Error('must not run');}};
  expect((await adjudicatePublication({...settings,bench:{...settings.bench,provider:'mock'}},proposed,packet,provider)).status).toBe('pending');
  expect((await adjudicatePublication({...settings,policy:{...settings.policy,maxLifetime:settings.policy.maxLifetime-1}},proposed,packet,provider)).status).toBe('pending');
  expect(calls).toBe(0);
 });
});
