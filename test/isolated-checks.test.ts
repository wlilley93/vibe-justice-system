import {describe,it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {exactArchive} from '../src/publication/exactArchive.js';
import {sandboxArguments,IsolatedSettingsSchema} from '../src/publication/isolatedChecks.js';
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
