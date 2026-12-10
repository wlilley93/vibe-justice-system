import {describe,it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {exactArchive} from '../src/publication/exactArchive.js';
import {sandboxArguments,IsolatedSettingsSchema,preparePreservationInput} from '../src/publication/isolatedChecks.js';
import {digestOf} from '../src/publication/permit.js';
import {readGovernanceCandidate} from '../src/publication/governanceWorker.js';
import type {Update} from '../src/publication/permit.js';
const dirs:string[]=[];
const temp=()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-isolation-'));dirs.push(dir);return dir;};
afterEach(()=>{for(const d of dirs.splice(0))fs.rmSync(d,{recursive:true,force:true});});
const git=(cwd:string,...args:string[])=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function fixture(){
 const repo=temp();git(repo,'init');git(repo,'config','user.name','Fixture');git(repo,'config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(repo,'.gitattributes'),'hidden.txt export-ignore\nsubstitute.txt export-subst\n');
 fs.writeFileSync(path.join(repo,'hidden.txt'),'must remain visible\n');
 fs.writeFileSync(path.join(repo,'substitute.txt'),'$Format:%H$\n');
 git(repo,'add','.');git(repo,'commit','-m','fixture');
 const head=git(repo,'rev-parse','HEAD');
 const update:Update={repository:'fixture/repo',refName:'refs/heads/canon',base:head,head,tree:git(repo,'rev-parse','HEAD^{tree}'),policy:'a'.repeat(64),verifier:'b'.repeat(64)};
 return {repo,update};
}
describe('isolated verification inputs',()=>{
 it('archives committed bytes despite export rules or modified working files',async()=>{
  const {repo,update}=fixture();fs.writeFileSync(path.join(repo,'hidden.txt'),'working tree differs');
  const archive=await exactArchive(path.join(repo,'.git'),temp(),update),out=temp();
  execFileSync('/usr/bin/tar',['-xf',archive,'-C',out]);
  expect(fs.readFileSync(path.join(out,'hidden.txt'),'utf8')).toBe('must remain visible\n');
  expect(fs.readFileSync(path.join(out,'substitute.txt'),'utf8')).toBe('$Format:%H$\n');
  expect(fs.readdirSync(out).sort()).toEqual(['.gitattributes','hidden.txt','substitute.txt']);
 });
 it('rejects mismatched tree binding and unsupported links',async()=>{
  const {repo,update}=fixture();
  await expect(exactArchive(path.join(repo,'.git'),temp(),{...update,tree:'f'.repeat(40)})).rejects.toThrow('binding');
  fs.symlinkSync('/outside',path.join(repo,'link'));git(repo,'add','link');git(repo,'commit','-m','link');
  await expect(exactArchive(path.join(repo,'.git'),temp(),{...update,head:git(repo,'rev-parse','HEAD'),tree:git(repo,'rev-parse','HEAD^{tree}')})).rejects.toThrow('Unsupported');
 });
 const settings=()=>IsolatedSettingsSchema.parse({image:'sha256:'+'a'.repeat(64),mirror:'/protected/mirror',release:'/protected/release',lean:'/protected/lean',work:'/protected/jobs',evidence:'/protected/evidence',denylist:'/protected/denylist'});
 it('fixes resource, privilege, network and mount restrictions independently of the candidate',()=>{
  const args=sandboxArguments(settings(),'/private/job/candidate.tar','tests','vjs-check-'+'b'.repeat(32));
  expect(args.slice(args.indexOf('--network'),args.indexOf('--network')+2)).toEqual(['--network','none']);
  expect(args).toContain('--read-only');expect(args).toContain('no-new-privileges');expect(args).toContain('65534:65534');
  expect(args.filter(a=>a.startsWith('type=bind,'))).toHaveLength(3);
  expect(args.filter(a=>a.startsWith('type=bind,')).every(a=>a.endsWith(',readonly'))).toBe(true);
  expect(args.join(' ')).not.toContain('docker.sock');expect(args.join(' ')).not.toContain('denylist');
 });
 it('allows the private register only in the non-executing boundary phase and rejects mount injection',()=>{
  const name='vjs-check-'+'b'.repeat(32);
  expect(()=>sandboxArguments(settings(),'/private/archive','tests',name,'/private/register')).toThrow();
  expect(()=>sandboxArguments(settings(),'/private/archive','boundary',name)).toThrow();
  expect(sandboxArguments(settings(),'/private/archive','boundary',name,'/private/register')).toContain('type=bind,src=/private/register,dst=/input/denylist,readonly');
  expect(()=>sandboxArguments(settings(),'/private/archive,bind-propagation=shared','tests',name)).toThrow();
 });
});

it('mounts pinned preservation input exclusively into the non-executing governance phase',()=>{
 const settings=IsolatedSettingsSchema.parse({image:'sha256:'+'a'.repeat(64),mirror:'/m',release:'/r',lean:'/l',work:'/w',evidence:'/e',denylist:'/d',preservation:{file:'/private/source',digest:'b'.repeat(64)}});
 const name='vjs-check-'+'c'.repeat(32);
 const args=sandboxArguments(settings,'/archive','governance',name,undefined,'/private/snapshot');
 expect(args).toContain('type=bind,src=/private/snapshot,dst=/input/preservation.json,readonly');
 expect(args).toContain('VJS_PRESERVATION_DIGEST='+'b'.repeat(64));
 for(const check of ['tests','typescript','lean','proofs','enforcement'] as const){
  expect(()=>sandboxArguments(settings,'/archive',check,name,undefined,'/private/snapshot')).toThrow('limited to governance');
  expect(sandboxArguments(settings,'/archive',check,name).join(' ')).not.toContain('preservation');
 }
 expect(()=>sandboxArguments(settings,'/archive','governance',name)).toThrow('required');
 expect(()=>sandboxArguments(settings,'/archive','governance',name,undefined,'/private/injected,readonly')).toThrow();
});
it('snapshots only private digest-matching preservation input and does not replace a staged snapshot',()=>{
 const dir=temp(),source=path.join(dir,'source.json'),job=path.join(dir,'job');fs.mkdirSync(job);
 const bundle={version:1,evidence:'private'};fs.writeFileSync(source,JSON.stringify(bundle),{mode:0o600});
 const settings=IsolatedSettingsSchema.parse({image:'sha256:'+'a'.repeat(64),mirror:'/m',release:'/r',lean:'/l',work:'/w',evidence:'/e',denylist:'/d',preservation:{file:source,digest:digestOf(bundle)}});
 const staged=preparePreservationInput(settings,job);expect(fs.readFileSync(staged,'utf8')).toBe(JSON.stringify(bundle));expect(fs.statSync(staged).mode&0o777).toBe(0o444);
 expect(()=>preparePreservationInput(settings,job)).toThrow();
 fs.writeFileSync(source,'{}');expect(()=>preparePreservationInput(settings,job)).toThrow('changed');
 fs.chmodSync(source,0o644);expect(()=>preparePreservationInput(settings,job)).toThrow('supervisor-owned');
 const link=path.join(dir,'link');fs.symlinkSync(source,link);expect(()=>preparePreservationInput({...settings,preservation:{...settings.preservation!,file:link}},job)).toThrow('supervisor-owned');
});
it('reads candidate programs as inert bytes and rejects filesystem links',()=>{
 const dir=temp(),marker=path.join(dir,'executed');
 fs.writeFileSync(path.join(dir,'malicious.mjs'),'require("fs").writeFileSync('+JSON.stringify(marker)+',"executed")');
 expect(readGovernanceCandidate(dir).size).toBe(1);expect(fs.existsSync(marker)).toBe(false);
 fs.symlinkSync('/etc/passwd',path.join(dir,'link'));expect(()=>readGovernanceCandidate(dir)).toThrow('links');
});
