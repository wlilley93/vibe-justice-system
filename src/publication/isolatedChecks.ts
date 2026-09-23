import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execa} from 'execa';
import {z} from 'zod';
import {REQUIRED_CHECKS,UpdateSchema,digestOf,type Update} from './permit.js';
import type {CheckVerifiers} from './receipts.js';
import {exactArchive} from './exactArchive.js';

const absolute=z.string().startsWith('/').refine(p=>!/[\r\n,]/.test(p));
export const IsolatedSettingsSchema=z.object({
 image:z.string().regex(/^sha256:[a-f0-9]{64}$/),
 mirror:absolute,release:absolute,lean:absolute,work:absolute,evidence:absolute,denylist:absolute,
 preservation:z.object({file:absolute,digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict().optional(),
 timeoutMs:z.number().int().min(1000).max(600000).default(180000),
}).strict();
export type IsolatedSettings=z.infer<typeof IsolatedSettingsSchema>;
type Check=typeof REQUIRED_CHECKS[number];
const env={PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/var/empty'};

export function sandboxArguments(settings:IsolatedSettings,archive:string,check:Check,name:string,denylist?:string,preservation?:string):string[]{
 const s=IsolatedSettingsSchema.parse(settings);
 if(!REQUIRED_CHECKS.includes(check)||!/^vjs-check-[a-f0-9]{32}$/.test(name))throw new Error('Invalid sandbox request');
 absolute.parse(archive);if(denylist)absolute.parse(denylist);if(preservation)absolute.parse(preservation);
 if((check==='boundary')!==!!denylist)throw new Error('Private register is limited to the boundary phase');
 if(check==='governance'&&(!preservation||!s.preservation))throw new Error('Protected preservation evidence required');
 if(check!=='governance'&&preservation)throw new Error('Private preservation evidence is limited to governance');
 const args=['run','--rm','--init','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','128','--memory','3g','--cpus','2','--user','65534:65534','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=2147483648',
  '--mount',`type=bind,src=${archive},dst=/input/candidate.tar,readonly`,
  '--mount',`type=bind,src=${s.release},dst=/opt/trusted,readonly`,
  '--mount',`type=bind,src=${s.lean},dst=/opt/lean,readonly`];
 if(denylist)args.push('--mount',`type=bind,src=${denylist},dst=/input/denylist,readonly`);
 if(preservation)args.push('--mount',`type=bind,src=${preservation},dst=/input/preservation.json,readonly`,'--env','VJS_PRESERVATION_DIGEST='+s.preservation!.digest);
 return [...args,s.image,check];
}

/** Snapshot and verify protected data before granting a container read access. */
export function preparePreservationInput(settings:IsolatedSettings,directory:string):string{
 const s=IsolatedSettingsSchema.parse(settings);if(!s.preservation)throw new Error('Protected preservation evidence required');
 const stat=fs.lstatSync(s.preservation.file);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.uid!==process.getuid?.()||stat.size>128*1024*1024)throw new Error('Private supervisor-owned preservation file required');
 const bytes=fs.readFileSync(s.preservation.file);
 if(digestOf(JSON.parse(bytes.toString('utf8')))!==s.preservation.digest)throw new Error('Protected preservation evidence changed');
 const file=path.join(directory,'preservation.json');fs.writeFileSync(file,bytes,{flag:'wx',mode:0o444});return file;
}

/** Privileged runner service only. It has Docker access but no signing keys.
 * This factory is not run inside the signer: IPC integration must authenticate
 * its observations. Settings and object mirror are protected supervisor inputs.
 * Every check starts a fresh container; only boundary gets the private register,
 * and only the non-executing governance phase gets preservation evidence. */
export function isolatedCheckVerifiers(settings:IsolatedSettings):CheckVerifiers {
 const s=IsolatedSettingsSchema.parse(settings);
 async function run(check:Check,input:Readonly<Update>){
  const update=UpdateSchema.parse(input);
  fs.mkdirSync(s.work,{recursive:true,mode:0o700});fs.mkdirSync(s.evidence,{recursive:true,mode:0o700});
  const dir=fs.mkdtempSync(path.join(s.work,'job-')),name='vjs-check-'+crypto.randomBytes(16).toString('hex');
  try{
   const archive=await exactArchive(s.mirror,dir,update);
   const archiveDigest=crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
   const register=check==='boundary'?path.join(dir,'denylist'):undefined;
   if(register){fs.copyFileSync(s.denylist,register);fs.chmodSync(register,0o444);}
   const preservation=check==='governance'?preparePreservationInput(s,dir):undefined;
   const result=await execa('/usr/bin/docker',sandboxArguments(s,archive,check,name,register,preservation),{env,extendEnv:false,timeout:s.timeoutMs,maxBuffer:2*1024*1024,reject:false});
   const evidence={update,check,image:s.image,archiveDigest,exitCode:result.exitCode,stdout:result.stdout,stderr:result.stderr};
   const evidenceDigest=digestOf(evidence),target=path.join(s.evidence,evidenceDigest+'.json');
   const fd=fs.openSync(target,'w',0o600);
   try{fs.writeFileSync(fd,JSON.stringify(evidence));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
   const directory=fs.openSync(s.evidence,'r');try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
   if(result.exitCode!==0)throw new Error('Independent '+check+' verification failed');
   return {update,evidenceDigest};
  }finally{
   // Killing a Docker client alone need not kill its daemon-managed container.
   try{await execa('/usr/bin/docker',['rm','--force',name],{env,extendEnv:false,timeout:15000,reject:false});}catch{}
   fs.rmSync(dir,{recursive:true,force:true});
  }
 }
 return Object.fromEntries(REQUIRED_CHECKS.map(check=>[check,(u:Readonly<Update>)=>run(check,u)])) as CheckVerifiers;
}
