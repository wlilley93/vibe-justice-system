#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createPrivateKey} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {ConfigSchema,EnvelopeSchema} from './permit.js';
import {githubAppCredentials} from './githubApp.js';
import {githubTransport} from './gitTransport.js';
import {publish} from './publish.js';

const absolute=z.string().refine(p=>path.isAbsolute(p)&&path.normalize(p)===p,'Canonical absolute path required');
export const PublisherSettingsSchema=z.object({
 version:z.literal(1),uid:z.number().int().positive(),policy:ConfigSchema,
 mirror:absolute,keyFile:absolute,
 app:z.object({clientId:z.string(),installationId:z.number().int().positive(),repositoryId:z.number().int().positive(),workflows:z.boolean().default(false)}).strict(),
}).strict();

/** Protected service paths must not be replaceable through any writable ancestor.
 * Root owns policy/code/mirror; only the publisher may own its key and state. */
export function protectedPath(file:string,owner:number,kind:'file'|'directory',secret=false,stat:typeof fs.lstatSync=fs.lstatSync):void {
 if(!path.isAbsolute(file)||path.normalize(file)!==file)throw new Error('Unprotected service path');
 let current=file,first=true;
 for(;;){
  const s=stat(current);
  if(s.isSymbolicLink()||(first?(kind==='file'?!s.isFile():!s.isDirectory()):!s.isDirectory())||
   (s.uid!==0&&s.uid!==owner)||(s.mode&0o022)||(first&&secret&&(s.mode&0o077)))throw new Error('Unprotected service path');
  const parent=path.dirname(current);if(parent===current)break;
  current=parent;first=false;
 }
}

/** Input is ONLY a signed envelope. Destination, mirror, policy, credentials and
 * executable choice come from root-owned installation settings, never the request. */
export async function publishConfigured(settings:unknown,input:unknown){
 const cfg=PublisherSettingsSchema.parse(settings),envelope=EnvelopeSchema.parse(input);
 if(process.getuid?.()!==cfg.uid)throw new Error('Protected publisher identity required');
 protectedPath(cfg.mirror,0,'directory');
 protectedPath(cfg.policy.leanDirectory,0,'directory');
 protectedPath(cfg.policy.stateDirectory,cfg.uid,'directory',true);
 // The publisher cannot run candidate hooks/config: its bare mirror is root-owned.
 protectedPath(path.join(cfg.mirror,'config'),0,'file');
 protectedPath(path.join(cfg.mirror,'HEAD'),0,'file');
 protectedPath(path.join(cfg.mirror,'objects'),0,'directory');
 protectedPath(path.join(cfg.mirror,'refs'),0,'directory');
 const credentials=githubAppCredentials({...cfg.app,repository:cfg.policy.repository},async()=>{
  // This code runs only after kernel admission and durable permit consumption.
  protectedPath(cfg.keyFile,cfg.uid,'file',true);
  return createPrivateKey(fs.readFileSync(cfg.keyFile));
 });
 return publish(cfg.policy,envelope,githubTransport(cfg.mirror,cfg.policy.repository,credentials));
}

async function main(){
 if(process.argv.length!==2)throw new Error('Publisher accepts stdin only');
 const config='/etc/vjs-publication/publisher.json';
 protectedPath(config,0,'file');
 const settings=JSON.parse(fs.readFileSync(config,'utf8'));
 const chunks:Buffer[]=[];let total=0;
 for(;;){const buffer=Buffer.alloc(4096),n=fs.readSync(0,buffer,0,buffer.length,null);if(!n)break;
  total+=n;if(total>65536)throw new Error('Oversized publication envelope');chunks.push(buffer.subarray(0,n));}
 const result=await publishConfigured(settings,JSON.parse(Buffer.concat(chunks).toString('utf8')));
 fs.writeSync(1,JSON.stringify({ok:true,result})+'\n');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(()=>{console.error('Publication failed; no success confirmed. A consumed permit cannot be reused.');process.exitCode=1;});
}
