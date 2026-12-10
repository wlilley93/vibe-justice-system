#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import { Command } from 'commander';
import { ConfigSchema,UpdateSchema,SignedReceiptSchema,EnvelopeSchema,policyDigest,issuePermit } from './permit.js';
import { installationDigest } from './installation.js';
import { admit } from './kernel.js';
import { readState,revoke } from './state.js';
import {adjudicatePublication} from './adjudicate.js';
import {setRoot} from '../paths.js';
import {setOutMode,finish} from '../out.js';
const json=(file:string)=>JSON.parse(fs.readFileSync(file,'utf8'));
const config=(file:string)=>ConfigSchema.parse(json(file));
const program=new Command().name('vjs-publication');
program.command('adjudicate <serviceConfig> <update> <packet>').description('Protected court service: file a typed publication decision; does not sign or push').action(async(file,u,p)=>{
 setOutMode('json');
 try{
  if(!path.isAbsolute(file))throw new Error('Protected absolute service configuration required');
  const service=z.object({jurisdiction:z.string().refine(path.isAbsolute),policy:z.string().refine(path.isAbsolute)}).strict().parse(json(file));
  setRoot(service.jurisdiction);
  const result=await adjudicatePublication({jurisdiction:service.jurisdiction,policy:config(service.policy),bench:json(path.join(service.jurisdiction,'vjs.config.json'))},json(u),json(p));
  finish('publication-adjudicate',{subject:result.key,status:result.status,exitCode:result.status==='resolved'?0:result.status==='needs_evidence'?7:8,result:{...result,publicationAuthorized:false}});
 }catch{finish('publication-adjudicate',{status:'pending',exitCode:8,result:{status:'pending',verified:false,publicationAuthorized:false,reason:'Protected publication court unavailable'}});}
});
program.command('fingerprint <config>').description('Compute the trusted policy and installed-verifier pins').action(file=>{
 const cfg=config(file);console.log(JSON.stringify({policy:policyDigest(cfg),verifier:installationDigest(cfg.leanDirectory)},null,2));
});
program.command('issue <config> <update> <courtReceipt> <checkReceipt>')
 .requiredOption('--key-id <id>').requiredOption('--private-key <file>')
 .description('Privileged issuer: requires independently signed verified court/check receipts')
 .action((file,u,a,c,o)=>{
  const cfg=config(file);
  if(installationDigest(cfg.leanDirectory)!==cfg.verifier)throw new Error('Verifier installation changed');
  const permit=issuePermit(UpdateSchema.parse(json(u)),SignedReceiptSchema.parse(json(a)),SignedReceiptSchema.parse(json(c)),cfg,o.keyId,fs.readFileSync(o.privateKey,'utf8'),Math.floor(Date.now()/1000));
  console.log(JSON.stringify(permit,null,2));
 });
program.command('verify <config> <update> <permit>').description('Diagnostic only: receive hook must derive facts from Git and consume the permit').action(async(file,u,p)=>{
 const cfg=config(file),envelope=EnvelopeSchema.parse(json(p));
 if(policyDigest(cfg)!==cfg.policy||installationDigest(cfg.leanDirectory)!==cfg.verifier)throw new Error('Trusted installation or policy drift');
 const state=readState(cfg.stateDirectory);
 const result=await admit(UpdateSchema.parse(json(u)),envelope,cfg,{now:Math.floor(Date.now()/1000),fresh:!state.used.includes(envelope.payload.id)&&!state.revoked.includes(envelope.payload.id),fastForward:true});
 console.log(JSON.stringify({...result,publicationAuthorized:false}));if(!result.allow)process.exitCode=1;
});
program.command('revoke <config> <id>').action(async(file,id)=>{await revoke(config(file).stateDirectory,id);console.log('Permit revoked');});
program.parseAsync().catch(()=>{console.error('Publication operation failed; no permission issued.');process.exitCode=1;});
