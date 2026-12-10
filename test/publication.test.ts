import {describe,it,expect,beforeAll,afterAll,beforeEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync,spawnSync} from 'node:child_process';
import {canonical,ConfigSchema,REQUIRED_CHECKS,issuePermit,policyDigest,type Update,type SignedReceipt,type PublicationConfig,type Envelope} from '../src/publication/permit.js';
import {installationDigest} from '../src/publication/installation.js';
import {admit} from '../src/publication/kernel.js';
import {revoke} from '../src/publication/state.js';
import {readState} from '../src/publication/state.js';
import {publish} from '../src/publication/publish.js';
import {gitTransport} from '../src/publication/gitTransport.js';
import {produceCheckReceipt,produceCourtReceipt,type CheckVerifiers,type PublicationCourt,type FiledPublication} from '../src/publication/receipts.js';
const repo=process.cwd(),lean=path.join(repo,'lean');
const hasLean=spawnSync('lake',['--version'],{cwd:lean}).status===0;
if(process.env.VJS_REQUIRE_PUBLICATION_TESTS==='1'&&!hasLean)throw new Error('Publication enforcement tests require the pinned Lean toolchain');
const pairs=Object.fromEntries(['issuer','court','checks'].map(role=>[role,crypto.generateKeyPairSync('ed25519')]));
const privateKey=pairs.issuer.privateKey.export({type:'pkcs8',format:'pem'}).toString();
const sign=<T>(payload:T)=>{const keyId=(payload as any).role??'issuer';return {keyId,payload,signature:crypto.sign(null,Buffer.from(canonical(payload)),pairs[keyId].privateKey).toString('base64url')};};
let dir:string,bare:string,work:string,base:string,head:string,other:string,cfg:PublicationConfig,update:Update;
const git=(cwd:string,...args:string[])=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const quote=(s:string)=>"'"+s.replaceAll("'","'\\''")+"'";
function permit(changes:Partial<Update>={}):Envelope {
 const now=Math.floor(Date.now()/1000),u={...update,...changes};
 const authority=sign({version:1,role:'court',update:u,expiresAt:now+600,approved:true,citation:'[2026] TST 1',recordDigest:'a'.repeat(64)}) as SignedReceipt;
 const checks=sign({version:1,role:'checks',update:u,expiresAt:now+600,approved:true,checks:[...REQUIRED_CHECKS]}) as SignedReceipt;
 // Mutated permits remain authentically signed fixtures, independent of the issuer safeguards.
 const good=issuePermit(update,sign({...authority.payload,update}) as SignedReceipt,sign({...checks.payload,update}) as SignedReceipt,cfg,'issuer',privateKey,now,300);
 return sign({...good.payload,update:u,authority,checks});
}
function push(envelope?:Envelope,extra:string[]=[]){
 const args=['-c','core.hooksPath=/dev/null','push','--no-verify','origin',head+':refs/heads/canon',...extra];
 if(envelope)args.push('-o','vjs-permit='+Buffer.from(JSON.stringify(envelope)).toString('base64url'));
 return spawnSync('git',args,{cwd:work,encoding:'utf8',timeout:45000});
}
describe.skipIf(!hasLean)('publication receiver: real Git transport and Lean verdict',()=>{
 beforeAll(()=>{
  execFileSync('lake',['build','Vjs'],{cwd:lean,stdio:'pipe'});
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-publication-test-'));bare=path.join(dir,'remote.git');work=path.join(dir,'work');
  git(dir,'init','--bare',bare);git(dir,'init',work);git(work,'config','user.name','fixture');git(work,'config','user.email','fixture@example.invalid');
  fs.writeFileSync(path.join(work,'file'),'base');git(work,'add','.');git(work,'commit','-m','base');base=git(work,'rev-parse','HEAD');
  git(work,'remote','add','origin',bare);git(work,'push','origin','HEAD:refs/heads/canon');
  fs.writeFileSync(path.join(work,'file'),'candidate');git(work,'commit','-am','candidate');head=git(work,'rev-parse','HEAD');
  fs.writeFileSync(path.join(work,'file'),'different');git(work,'commit','-am','different');other=git(work,'rev-parse','HEAD');
  cfg=ConfigSchema.parse({repository:'fixture/repo',protectedRefs:['refs/heads/canon'],authority:'f'.repeat(64),policy:'c'.repeat(64),verifier:installationDigest(lean),keys:Object.entries(pairs).map(([id,pair])=>({id,pem:pair.publicKey.export({type:'spki',format:'pem'}).toString(),roles:[id]})),leanDirectory:lean,stateDirectory:path.join(dir,'state')});
  cfg.policy=policyDigest(cfg);
  update={repository:cfg.repository,refName:'refs/heads/canon',base,head,tree:git(work,'rev-parse',head+'^{tree}'),policy:cfg.policy,verifier:cfg.verifier};
  fs.writeFileSync(path.join(dir,'policy.json'),JSON.stringify(cfg));
  const hook=path.join(bare,'hooks/pre-receive');
  const loader=createRequire(import.meta.url).resolve('tsx');
  fs.writeFileSync(hook,'#!/bin/sh\nexec '+[process.execPath,'--import',loader,path.join(repo,'src/publication/receive.ts'),path.join(dir,'policy.json')].map(quote).join(' ')+'\n',{mode:0o755});
  git(bare,'config','receive.advertisePushOptions','true');
 },60000);
 beforeEach(()=>{git(bare,'update-ref','refs/heads/canon',base);fs.rmSync(cfg.stateDirectory,{recursive:true,force:true});fs.writeFileSync(path.join(dir,'policy.json'),JSON.stringify(cfg));});
 afterAll(()=>fs.rmSync(dir,{recursive:true,force:true}));
 it('rejects a push with no permit despite --no-verify',()=>{
  const r=push();expect(r.status,r.stderr).not.toBe(0);expect(git(bare,'rev-parse','refs/heads/canon')).toBe(base);
 });
 it('admits exactly the authorized update with verified court and check receipts',()=>{
  const r=push(permit());expect(r.status,r.stderr).toBe(0);expect(git(bare,'rev-parse','refs/heads/canon')).toBe(head);
 });
 it.each(['repository','refName','base','head','tree','policy','verifier'] as const)('rejects a signed permit bound to a different %s',field=>{
  const alternatives={repository:'different/repo',refName:'refs/heads/main',base:other,head:other,tree:'d'.repeat(40),policy:'d'.repeat(64),verifier:'d'.repeat(64)};
  const r=push(permit({[field]:alternatives[field]}));expect(r.status,r.stderr).not.toBe(0);
 });
 it('rejects signature tampering and missing mandatory check receipts',()=>{
  const p=permit();p.payload.expiresAt++;expect(push(p).status).not.toBe(0);
  const q=permit();q.payload.checks.payload.checks=['tests'];q.payload.checks=sign(q.payload.checks.payload);const malformed=sign(q.payload);expect(push(malformed).status).not.toBe(0);
 });
 it('rejects expired permits, revocation and replay',async()=>{
  const expired=permit();expired.payload.issuedAt-=1000;expired.payload.expiresAt-=1000;expect(push(sign(expired.payload)).status).not.toBe(0);
  const revoked=permit();await revoke(cfg.stateDirectory,revoked.payload.id);expect(push(revoked).status).not.toBe(0);
  const p=permit();expect(push(p).status).toBe(0);git(bare,'update-ref','refs/heads/canon',base);expect(push(p).status).not.toBe(0);
 });
 it('denies checker/policy installation drift and unavailable Lean',async()=>{
  fs.writeFileSync(path.join(dir,'policy.json'),JSON.stringify({...cfg,verifier:'e'.repeat(64)}));expect(push(permit()).status).not.toBe(0);
  const result=await admit(update,permit(),{...cfg,leanDirectory:path.join(dir,'missing')},{now:Math.floor(Date.now()/1000),fresh:true,fastForward:true});expect(result.allow).toBe(false);
 });
 it('rejects an otherwise signed permit without verified court authority',()=>{
  const p=permit();delete p.payload.authority.payload.recordDigest;
  p.payload.authority=sign(p.payload.authority.payload);
  expect(push(sign(p.payload)).status).not.toBe(0);
 });
 it('rejects future-issued permits and a forced non-fast-forward update',()=>{
  const future=permit();future.payload.issuedAt+=600;future.payload.expiresAt+=600;
  future.payload.authority.payload.expiresAt+=600;future.payload.authority=sign(future.payload.authority.payload);
  future.payload.checks.payload.expiresAt+=600;future.payload.checks=sign(future.payload.checks.payload);
  expect(push(sign(future.payload)).status).not.toBe(0);
  // Seed the disposable remote ahead, then try the older candidate with --force.
  git(work,'-c','core.hooksPath=/dev/null','push','origin',other+':refs/heads/staging');
  git(bare,'update-ref','refs/heads/canon',other);
  expect(push(permit({base:other}),['--force']).status).not.toBe(0);
  expect(git(bare,'rev-parse','refs/heads/canon')).toBe(other);
 });
 it('rejects mixed multi-ref transactions rather than admitting a side update',()=>{
  expect(push(permit(),[other+':refs/heads/side']).status).not.toBe(0);
  expect(spawnSync('git',['show-ref','--verify','refs/heads/side'],{cwd:bare}).status).not.toBe(0);
 });
 // GitHub has no receive hook: isolate the publisher-side admission tests from
 // the receiver fixture while preserving real Git transport and the Lean gate.
 async function withoutReceiver(fn:()=>Promise<void>){
  const hook=path.join(bare,'hooks/pre-receive'),saved=fs.readFileSync(hook);
  fs.unlinkSync(hook);try{await fn();}finally{fs.writeFileSync(hook,saved,{mode:0o755});}
 }
 it('publisher admits the exact update and acquires write credentials only after durable consumption',async()=>{
  await withoutReceiver(async()=>{
   const p=permit();let acquired=0;
   const transport=gitTransport(work,bare,async()=>{acquired++;expect(readState(cfg.stateDirectory).used).toContain(p.payload.id);return {};});
   const result=await publish(cfg,p,transport);
   expect(result.published).toBe(true);expect(acquired).toBe(1);expect(git(bare,'rev-parse','refs/heads/canon')).toBe(head);
   await expect(publish(cfg,p,transport)).rejects.toThrow();expect(acquired).toBe(1);
  });
 });
 it('publisher rejects missing, tampered, revoked and wrong-tree permits before credentials',async()=>{
  let acquired=0;const transport=gitTransport(work,bare,async()=>{acquired++;return {};});
  await expect(publish(cfg,null,transport)).rejects.toThrow();
  const tampered=permit();tampered.payload.expiresAt++;
  await expect(publish(cfg,tampered,transport)).rejects.toThrow();
  const revoked=permit();await revoke(cfg.stateDirectory,revoked.payload.id);
  await expect(publish(cfg,revoked,transport)).rejects.toThrow();
  await expect(publish(cfg,permit({tree:'d'.repeat(40)}),transport)).rejects.toThrow();
  expect(acquired).toBe(0);expect(git(bare,'rev-parse','refs/heads/canon')).toBe(base);
 });
 it('publisher exact lease rejects a remote race and burns the permit',async()=>{
  await withoutReceiver(async()=>{
   const p=permit();
   // Ensure the racing commit is available at the remote before moving its ref.
   git(work,'-c','core.hooksPath=/dev/null','push',bare,other+':refs/heads/staging');
   const transport=gitTransport(work,bare,async()=>{git(bare,'update-ref','refs/heads/canon',other);return {};});
   await expect(publish(cfg,p,transport)).rejects.toThrow('Remote publication failed');
   expect(git(bare,'rev-parse','refs/heads/canon')).toBe(other);
   expect(readState(cfg.stateDirectory).used).toContain(p.payload.id);
   git(bare,'update-ref','refs/heads/canon',base);
   await expect(publish(cfg,p,gitTransport(work,bare))).rejects.toThrow();
  });
 });
 it('publisher rejects stale bases and non-fast-forward changes without credentials',async()=>{
  git(work,'-c','core.hooksPath=/dev/null','push',bare,other+':refs/heads/staging');
  git(bare,'update-ref','refs/heads/canon',other);
  let acquired=0;const transport=gitTransport(work,bare,async()=>{acquired++;return {};});
  await expect(publish(cfg,permit(),transport)).rejects.toThrow();
  await expect(publish(cfg,permit({base:other}),transport)).rejects.toThrow();
  expect(acquired).toBe(0);expect(git(bare,'rev-parse','refs/heads/canon')).toBe(other);
 });
 it('publisher burns authorization when the credential broker is unavailable',async()=>{
  const p=permit();let calls=0;
  const transport=gitTransport(work,bare,async()=>{calls++;throw new Error('broker unavailable');});
  await expect(publish(cfg,p,transport)).rejects.toThrow();
  expect(readState(cfg.stateDirectory).used).toContain(p.payload.id);
  await expect(publish(cfg,p,transport)).rejects.toThrow();expect(calls).toBe(1);
  expect(git(bare,'rev-parse','refs/heads/canon')).toBe(base);
 });
 const signer=(role:string)=>({keyId:role,privateKey:pairs[role].privateKey.export({type:'pkcs8',format:'pem'}).toString()});
 const verifiers=()=>Object.fromEntries(REQUIRED_CHECKS.map(check=>[check,async(u:Update)=>({update:{...u},evidenceDigest:'a'.repeat(64)})])) as CheckVerifiers;
 const filing=():FiledPublication=>({update:{...update},decision:'permit',status:'standing',citation:'[2026] TST 1',recordDigest:'a'.repeat(64),proofDigest:'b'.repeat(64),authorityDigest:cfg.authority!});
 const court=(value:FiledPublication):PublicationCourt=>({async withVerifiedFiling(_u,consume){return consume(value);}});
 it('produces distinct signed receipts only after all protected observations',async()=>{
  const checks=await produceCheckReceipt(cfg,update,verifiers(),signer('checks'));
  const authority=await produceCourtReceipt(cfg,update,court(filing()),signer('court'));
  expect(checks.payload.checks).toEqual(REQUIRED_CHECKS);
  expect(checks.payload.recordDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(()=>issuePermit(update,authority,checks,cfg,'issuer',privateKey,Math.floor(Date.now()/1000),60)).not.toThrow();
 });
 it('refuses missing, failed or incorrectly bound independent check observations',async()=>{
  const missing=verifiers();delete (missing as any).governance;
  await expect(produceCheckReceipt(cfg,update,missing,signer('checks'))).rejects.toThrow();
  const failed=verifiers();failed.boundary=async()=>{throw new Error('unresolved privacy finding');};
  await expect(produceCheckReceipt(cfg,update,failed,signer('checks'))).rejects.toThrow();
  const wrong=verifiers();wrong.proofs=async u=>({update:{...u,head:other},evidenceDigest:'a'.repeat(64)});
  await expect(produceCheckReceipt(cfg,update,wrong,signer('checks'))).rejects.toThrow();
 });
 it('refuses negative, superseded, unproved or differently bound court findings',async()=>{
  for(const value of [{...filing(),decision:'deny'},{...filing(),status:'overturned'},{...filing(),proofDigest:undefined},{...filing(),authorityDigest:'0'.repeat(64)},{...filing(),update:{...update,head:other}}]){
   await expect(produceCourtReceipt(cfg,update,court(value as any),signer('court'))).rejects.toThrow();
  }
 });
 it('does not accept a court adapter return value instead of a verification session',async()=>{
  const bypass={async withVerifiedFiling(){return {approved:true};}} as unknown as PublicationCourt;
  await expect(produceCourtReceipt(cfg,update,bypass,signer('court'))).rejects.toThrow();
  const interrupted:PublicationCourt={async withVerifiedFiling(_u,consume){consume(filing());throw new Error('filing verification interrupted');}};
  await expect(produceCourtReceipt(cfg,update,interrupted,signer('court'))).rejects.toThrow();
 });
 it('rejects receipt role substitution and wrong signing keys',async()=>{
  await expect(produceCheckReceipt(cfg,update,verifiers(),signer('court'))).rejects.toThrow();
  await expect(produceCourtReceipt(cfg,update,court(filing()),{...signer('checks'),keyId:'court'})).rejects.toThrow();
 });
});
