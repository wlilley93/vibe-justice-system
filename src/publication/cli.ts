#!/usr/bin/env node
import fs from 'node:fs';
import { Command } from 'commander';
import { ConfigSchema,UpdateSchema,SignedReceiptSchema,EnvelopeSchema,policyDigest,issuePermit } from './permit.js';
import { installationDigest } from './installation.js';
import { admit } from './kernel.js';
import { readState,revoke } from './state.js';
const json=(file:string)=>JSON.parse(fs.readFileSync(file,'utf8'));
const config=(file:string)=>ConfigSchema.parse(json(file));
const program=new Command().name('vjs-publication');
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
