import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execa} from 'execa';
import {setRoot} from '../src/paths.js';
import {fileRuling} from '../src/court/store.js';
const repo=process.cwd();let dir:string;
beforeEach(()=>{
 dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-cli-'));setRoot(dir);
 fs.mkdirSync(path.join(dir,'.justice'));
 fs.mkdirSync(path.join(dir,'law'));
 fs.writeFileSync(path.join(dir,'law/genesis.md'),'fixture');
 fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'mock',citationCourtCode:'TST',maxJsonRepairs:0}));
 fs.cpSync(path.join(repo,'prompts'),path.join(dir,'prompts'),{recursive:true});
});
afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}));
async function cli(args:string[]){
 const result=await execa(process.execPath,['--import','tsx',path.join(repo,'src/cli.ts'),'--root',dir,'--json',...args],{cwd:repo,reject:false});
 return {code:result.exitCode,body:JSON.parse(result.stdout)};
}
describe('rule CLI compatibility',()=>{
 it('preserves the JSON envelope and returns exact hits without any configured provider fixture',async()=>{
  await fileRuling({allocate:async()=>'[2026] TST 1'},'first-instance','known','adhoc',{question:'Old',facts:'Facts',ruling:'Standing',reasoning:'Reasons',lawApplied:[]});
  const {code,body}=await cli(['rule','known','--question','Old','--facts','Facts']);
  expect(code).toBe(0);expect(body.vjs).toBe(1);expect(body.ok).toBe(true);
  expect(body.result.reused).toBe(true);expect(body.result.ruling.ruling).toBe('Standing');
 });
 it('returns pending exit 8 without claiming verification when the provider fails',async()=>{
  const {code,body}=await cli(['rule','open','--question','New','--facts','Facts']);
  expect(code).toBe(8);expect(body.status).toBe('pending');expect(body.result.verified).toBe(false);
  expect(fs.existsSync(path.join(dir,'.justice/INDEX.md'))).toBe(false);
 });
 it('reports a failed appeal provider as pending in the JSON envelope',async()=>{
  await fileRuling({allocate:async()=>'[2026] TST 1'},'first-instance','known','adhoc',{question:'Old',facts:'Facts',ruling:'Standing',reasoning:'Reasons',lawApplied:[]});
  const {code,body}=await cli(['appeal','[2026] TST 1','--grounds','Challenge']);
  expect(code).toBe(8);expect(body.status).toBe('pending');expect(body.result.verified).toBe(false);
  expect(body.result.citation).toBe('[2026] TST 1');
 });
 it('accepts structured packets without explicit keys and keeps missing parties explicit',async()=>{
  const file=path.join(dir,'packet.json');fs.writeFileSync(file,JSON.stringify({schemaVersion:1,question:'New'}));
  const {code,body}=await cli(['rule','--case',file]);expect(code).toBe(8);expect(body.result.key).toMatch(/^case:[a-f0-9]{64}$/);
  const saved=JSON.parse(fs.readFileSync(path.join(dir,'.court/cases',body.result.key.slice(5)+'.json'),'utf8'));
  expect(saved.packet.actor).toBeNull();expect(saved.packet.claimant).toBeNull();expect(saved.packet.defendant).toBeNull();
 });
});

it('returns the JSON error envelope for an invalid split resume ID',async()=>{
 const {code,body}=await cli(['procedures','resume-split','../escape']);
 expect(code).toBe(1);expect(body.vjs).toBe(1);expect(body.ok).toBe(false);
 expect(JSON.stringify(body.error)).toContain('Invalid split evaluation ID');
 expect(fs.existsSync(path.join(dir,'.court/evaluations'))).toBe(false);
});
