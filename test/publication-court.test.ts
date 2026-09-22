import {beforeAll,beforeEach,afterAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {root,setRoot} from '../src/paths.js';
import {protectedCourtAdapter,publicationQuestionKey} from '../src/publication/courtAdapter.js';
import type {Update} from '../src/publication/permit.js';
const repository=process.cwd(),available=spawnSync('lake',['--version'],{cwd:path.join(repository,'lean')}).status===0;
if(process.env.VJS_REQUIRE_PUBLICATION_TESTS==='1'&&!available)throw new Error('Court adapter tests require Lean');
let dir:string,oldRoot:string,book:any[],citation:string;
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
  fs.cpSync(path.join(repository,'lean'),path.join(dir,'lean'),{recursive:true,filter:p=>!p.includes('/.lake')});
  fs.mkdirSync(path.join(dir,'lean','.lake'));
  fs.symlinkSync(path.join(repository,'lean','.lake','packages'),path.join(dir,'lean','.lake','packages'));
  fs.cpSync(path.join(repository,'lean','.lake','build'),path.join(dir,'lean','.lake','build'),{recursive:true});
  book=JSON.parse(fs.readFileSync(path.join(repository,'.justice','book.json'),'utf8'));
  const ruling=book.find(e=>e.kind==='ruling'&&!book.some(other=>other.supersedes?.year===e.year&&other.supersedes?.ordinal===e.ordinal));
  citation=`[${ruling.year}] VJS ${ruling.ordinal}`;
 });
 beforeEach(()=>{
  setRoot(dir);
  fs.writeFileSync(path.join(dir,'.justice','book.json'),JSON.stringify(book));
  fs.writeFileSync(path.join(dir,'.justice','INDEX.md'),`| ${citation} | first-instance | ${publicationQuestionKey(update)} | ${judgment} |\n`);
  fs.copyFileSync(path.join(repository,'lean','Vjs','Book.lean'),path.join(dir,'lean','Vjs','Book.lean'));
  writeRuling();
 });
 afterAll(()=>{setRoot(oldRoot);fs.rmSync(dir,{recursive:true,force:true});});
 it('replays real Lean proofs and supplies evidence while holding the court lock',async()=>{
  const result=await protectedCourtAdapter(dir).withVerifiedFiling(update,filing=>{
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
  await expect(protectedCourtAdapter(dir).withVerifiedFiling(update,()=>{throw new Error('must not reach signing');})).rejects.not.toThrow('must not reach signing');
 });
 it('rejects ledger/proof drift before signing',async()=>{
  fs.appendFileSync(path.join(dir,'lean','Vjs','Book.lean'),'\n-- drift\n');
  await expect(protectedCourtAdapter(dir).withVerifiedFiling(update,()=>true)).rejects.toThrow('does not match');
 });
 it('does not produce a receipt when Lean is unavailable',async()=>{
  const previous=process.env.PATH;process.env.PATH='/nonexistent-vjs-toolchain';
  try{await expect(protectedCourtAdapter(dir).withVerifiedFiling(update,()=>true)).rejects.toThrow();}
  finally{process.env.PATH=previous;}
 });
 it('rejects duplicate standing records and wrong jurisdiction',async()=>{
  fs.appendFileSync(path.join(dir,'.justice','INDEX.md'),fs.readFileSync(path.join(dir,'.justice','INDEX.md')));
  await expect(protectedCourtAdapter(dir).withVerifiedFiling(update,()=>true)).rejects.toThrow('One standing');
  await expect(protectedCourtAdapter(repository).withVerifiedFiling(update,()=>true)).rejects.toThrow('Unexpected');
 });
});
