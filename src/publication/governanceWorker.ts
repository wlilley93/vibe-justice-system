import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {verifyPublicationPreservation} from './governancePreservation.js';
/** Read the extracted exact tree as data before sandbox scaffolding is added. */
export function readGovernanceCandidate(directory:string):Map<string,Uint8Array>{
 const files=new Map<string,Uint8Array>();let total=0;
 const visit=(relative:string)=>{
  const target=path.join(directory,relative),stat=fs.lstatSync(target);
  if(stat.isSymbolicLink())throw new Error('Candidate links are forbidden');
  if(stat.isDirectory()){for(const name of fs.readdirSync(target))visit(relative?relative+'/'+name:name);return;}
  if(!stat.isFile())throw new Error('Candidate special files are forbidden');
  total+=stat.size;if(total>128*1024*1024||files.size>=20000)throw new Error('Candidate exceeds governance input limit');
  files.set(relative,fs.readFileSync(target));
 };visit('');return files;
}
export function runGovernancePreservation(directory:string,evidenceFile:string,digest:string){
 return verifyPublicationPreservation(JSON.parse(fs.readFileSync(evidenceFile,'utf8')),digest,readGovernanceCandidate(directory));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{if(process.argv.length!==5)throw new Error('Invalid governance invocation');
  console.log(JSON.stringify(runGovernancePreservation(process.argv[2],process.argv[3],process.argv[4])));
 }catch{console.error('Protected preservation verification failed');process.exitCode=1;}
}
