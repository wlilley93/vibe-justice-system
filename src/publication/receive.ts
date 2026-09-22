#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { ConfigSchema,EnvelopeSchema,UpdateSchema,type PublicationConfig,type Envelope,policyDigest } from './permit.js';
import { admit } from './kernel.js';
import { installationDigest } from './installation.js';
import { locked,readState,saveState } from './state.js';

export async function receive(cfg:PublicationConfig,lines:string,options:string[],repositoryDirectory:string):Promise<void>{
  const updates=lines.trim().split('\n').filter(Boolean).map(line=>{
    const [base,head,refName,...extra]=line.split(' ');
    if(extra.length||!base||!head||!refName)throw new Error('Invalid receive update');
    return {base,head,refName};
  });
  const governed=updates.filter(u=>cfg.protectedRefs.includes(u.refName));
  if(!governed.length)return;
  if(updates.length!==1)throw new Error('Canonical publication requires one atomic ref update');
  if(policyDigest(cfg)!==cfg.policy)throw new Error('Trusted policy content has changed');
  if(installationDigest(cfg.leanDirectory)!==cfg.verifier)throw new Error('Trusted verifier installation has changed');
  const u=governed[0];
  if(!/^[a-f0-9]{40}$/.test(u.base)||! /^[a-f0-9]{40}$/.test(u.head)||/^0+$/.test(u.base)||/^0+$/.test(u.head))throw new Error('Canonical creation/deletion requires separate constitutional initialization');
  const git=(args:string[])=>execa('git',args,{cwd:repositoryDirectory,reject:false,timeout:15000});
  const current=await git(['rev-parse','--verify',u.refName]);
  if(current.exitCode!==0||current.stdout.trim()!==u.base)throw new Error('Remote base changed');
  const tree=await git(['rev-parse','--verify',u.head+'^{tree}']);
  if(tree.exitCode!==0)throw new Error('Proposed commit is unavailable');
  const update=UpdateSchema.parse({...u,tree:tree.stdout.trim(),repository:cfg.repository,policy:cfg.policy,verifier:cfg.verifier});
  const forward=await git(['merge-base','--is-ancestor',u.base,u.head]);
  let envelope:Envelope|null=null;
  const supplied=options.filter(o=>o.startsWith('vjs-permit='));
  if(supplied.length>1)throw new Error('Ambiguous permits');
  if(supplied.length){
    const encoded=supplied[0].slice('vjs-permit='.length);
    if(encoded.length>48000||!/^[A-Za-z0-9_-]+$/.test(encoded))throw new Error('Malformed permit transport');
    envelope=EnvelopeSchema.parse(JSON.parse(Buffer.from(encoded,'base64url').toString('utf8')));
  }
  await locked(cfg.stateDirectory,async()=>{
    const state=readState(cfg.stateDirectory),id=envelope?.payload.id;
    const decision=await admit(update,envelope,cfg,{fresh:!!id&&!state.used.includes(id)&&!state.revoked.includes(id),fastForward:forward.exitCode===0,now:Math.floor(Date.now()/1000)});
    if(!decision.allow)throw new Error(decision.reason);
    // Consume before Git updates the ref: an interrupted/rejected receive burns
    // the permit safely. A replacement needs fresh automatic authorization.
    state.used.push(id!);saveState(cfg.stateDirectory,state);
    fs.appendFileSync(path.join(cfg.stateDirectory,'admissions.jsonl'),JSON.stringify({at:new Date().toISOString(),id,update})+'\n',{mode:0o600});
  });
}
async function main(){
  const configPath=process.argv[2];
  if(!configPath||!path.isAbsolute(configPath))throw new Error('A protected absolute policy path is required');
  const cfg=ConfigSchema.parse(JSON.parse(fs.readFileSync(configPath,'utf8')));
  const count=Number(process.env.GIT_PUSH_OPTION_COUNT??0);
  if(!Number.isSafeInteger(count)||count<0||count>16)throw new Error('Invalid push options');
  const options=Array.from({length:count},(_,i)=>process.env['GIT_PUSH_OPTION_'+i]??'');
  await receive(cfg,fs.readFileSync(0,'utf8'),options,process.cwd());
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(()=>{console.error('VJS DENY: publication permit missing, invalid, stale, or verifier unavailable. No publication authorized.');process.exitCode=1;});
}
