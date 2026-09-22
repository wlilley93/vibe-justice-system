#!/usr/bin/env node
import fs from 'node:fs';
import {REQUIRED_CHECKS,UpdateSchema} from './permit.js';
import {isolatedCheckVerifiers,IsolatedSettingsSchema} from './isolatedChecks.js';

async function main(){
 if(process.getuid?.()!==0||process.argv.length!==3)throw new Error('Protected worker invocation required');
 const check=process.argv[2] as typeof REQUIRED_CHECKS[number];
 if(!REQUIRED_CHECKS.includes(check))throw new Error('Unknown independent check');
 const chunks:Buffer[]=[];let total=0;
 for(;;){const buffer=Buffer.alloc(4096),n=fs.readSync(0,buffer,0,buffer.length,null);if(!n)break;total+=n;if(total>16384)throw new Error('Oversized check request');chunks.push(buffer.subarray(0,n));}
 const update=UpdateSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
 const settings=IsolatedSettingsSchema.parse(JSON.parse(fs.readFileSync('/etc/vjs-publication/checker.json','utf8')));
 const result=await isolatedCheckVerifiers(settings)[check](update);
 fs.writeSync(1,JSON.stringify(result)+'\n');
}
main().catch(()=>{console.error('Independent verification failed; no check receipt issued');process.exitCode=1;});
