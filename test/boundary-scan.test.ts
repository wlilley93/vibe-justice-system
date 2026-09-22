import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
const repository=process.cwd(),gitBinary=execFileSync('which',['git'],{encoding:'utf8'}).trim();
let dir:string,root:string,register:string;
const secret=()=> 'ghp_'+crypto.randomBytes(24).toString('hex');
const quote=(s:string)=>"'"+s.replaceAll("'","'\\''")+"'";
const git=(...args:string[])=>execFileSync(gitBinary,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function scan(arg?:string,env:NodeJS.ProcessEnv={}){
 const r=spawnSync('bash',[path.join(root,'scripts/boundary-scan.sh'),...(arg?[arg]:[])],{cwd:root,encoding:'utf8',env:{...process.env,VJS_DENYLIST:register,TMPDIR:dir,...env}});
 return {status:r.status,output:r.stdout+r.stderr};
}
function write(file:string,text:string){fs.writeFileSync(path.join(root,file),text);git('add','--',file);}
beforeEach(()=>{
 dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-boundary-test-'));root=path.join(dir,'repo');fs.mkdirSync(root);
 git('init');git('config','user.name','fixture');git('config','user.email','fixture@example.invalid');
 fs.mkdirSync(path.join(root,'scripts/lib'),{recursive:true});
 fs.copyFileSync(path.join(repository,'scripts/boundary-scan.sh'),path.join(root,'scripts/boundary-scan.sh'));
 fs.copyFileSync(path.join(repository,'scripts/lib/denylist.py'),path.join(root,'scripts/lib/denylist.py'));
 register=path.join(dir,'register');fs.writeFileSync(register,crypto.createHash('sha256').update('privatefixture').digest('hex')+' # synthetic fixture\n');
 write('readme','ordinary text\n');git('commit','-m','initial');
});
afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}));
describe('publication boundary scanner',()=>{
 it('does not import candidate Python modules or PYTHONPATH while scanning',()=>{
  fs.writeFileSync(path.join(root,'hashlib.py'),'import os\nopen("import-executed", "w").write("candidate code ran")\nos._exit(0)\n');
  write('readme',secret()+'\n');
  const result=scan(undefined,{PYTHONPATH:root});
  expect(result.status).toBe(1);expect(result.output).toContain('github token');
  expect(fs.existsSync(path.join(root,'import-executed'))).toBe(false);
 });
 it('accepts clean tracked text, staged-only edits and an empty tracked tree',()=>{
  expect(scan().status).toBe(0);expect(scan('--cached').status).toBe(0);
  git('rm','readme');expect(scan().status).toBe(0);
 });
 it('checks tracked working-tree changes while --cached remains staged-only',()=>{
  const token=secret();fs.writeFileSync(path.join(root,'readme'),token+'\n');
  expect(scan().status).toBe(1);expect(scan('--cached').status).toBe(0);
 });
 it('never prints a matched credential or its prefix on either stream',()=>{
  const token=secret();write('readme',token+'\n');
  for(const mode of [undefined,'--cached']){const r=scan(mode);expect(r.status).toBe(1);expect(r.output).toContain('github token');expect(r.output).not.toContain(token.slice(0,24));}
 });
 it('scans added +++ content and multiple hunks without interpreting them as filenames',()=>{
  write('readme','a\n'+Array.from({length:20},(_,i)=>'line '+i).join('\n')+'\nz\n');git('commit','-m','multiline');
  const token=secret();write('readme','++ '+token+'\n'+Array.from({length:20},(_,i)=>'line '+i).join('\n')+'\nprivatefixture\n');
  const r=scan('--cached');expect(r.status).toBe(1);expect(r.output).toContain('github token');expect(r.output).toContain('hash match');
 });
 it('preserves unusual filename boundaries and redacts credential-shaped addresses',()=>{
  const token=secret(),file='odd:42:name\n'+token+'.txt';write(file,token+'\n');
  for(const mode of [undefined,'--cached']){const r=scan(mode);expect(r.status).toBe(1);expect(r.output).toContain('github token');expect(r.output).not.toContain(token.slice(0,24));}
 });
 it('blocks invalid revisions and cleans temporary files on failure',()=>{
  const before=fs.readdirSync(dir).sort();expect(scan('not-a-revision').status).not.toBe(0);expect(fs.readdirSync(dir).sort()).toEqual(before);
 });
 it.each(['grep','diff'])('blocks %s failure even after partial output',mode=>{
  const bin=path.join(dir,'bin');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'git'),'#!/bin/sh\ncase " $* " in *" '+mode+' "*) printf "partial"; exit 128;; esac\nexec '+quote(gitBinary)+' "$@"\n',{mode:0o755});
  const r=scan(mode==='diff'?'--cached':undefined,{PATH:bin+path.delimiter+process.env.PATH});
  expect(r.status).not.toBe(0);expect(r.output).toContain('Git '+mode+' failed');
 });
 it('does not treat grep exit 1 with a read error as an empty tree',()=>{
  const bin=path.join(dir,'bin');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'git'),'#!/bin/sh\ncase " $* " in *" grep "*) echo "read failed" >&2; exit 1;; esac\nexec '+quote(gitBinary)+' "$@"\n',{mode:0o755});
  const r=scan(undefined,{PATH:bin+path.delimiter+process.env.PATH});expect(r.status).not.toBe(0);expect(r.output).toContain('Git grep failed');
 });
 it.skipIf(process.getuid?.()===0)('blocks a real unreadable tracked file',()=>{
  fs.chmodSync(path.join(root,'readme'),0);
  try{const r=scan();expect(r.status).not.toBe(0);expect(r.output).toContain('Git grep failed');}
  finally{fs.chmodSync(path.join(root,'readme'),0o600);}
 });
 it('redacts private terms separated by underscores in diagnostic filenames',()=>{
  write('prefix_privatefixture.txt','privatefixture\n');
  for(const mode of [undefined,'--cached']){const r=scan(mode);expect(r.status).toBe(1);expect(r.output).not.toContain('privatefixture');expect(r.output).toContain('[REDACTED]');}
 });
 it('blocks absent, empty and malformed privacy registers',()=>{
  for(const contents of ['', 'invalid']){fs.writeFileSync(register,contents);expect(scan().status).not.toBe(0);}
  fs.rmSync(register);expect(scan().status).not.toBe(0);
 });
 it('scans an exact revision range and does not flag removed content',()=>{
  const token=secret();write('readme',token+'\n');git('commit','-m','fixture secret');
  expect(scan('HEAD~1..HEAD').status).toBe(1);
  write('readme','ordinary replacement\n');git('commit','-m','removed');expect(scan('HEAD~1..HEAD').status).toBe(0);
 });
});
