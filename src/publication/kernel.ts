import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execa } from 'execa';
import { type Update, type Envelope, type PublicationConfig, evidence } from './permit.js';

function leanUpdate(u:Update){
  return '{ '+Object.entries(u).map(([k,v])=>k+' := '+JSON.stringify(v)).join(', ')+' : Update }';
}
/** The trusted installation's Lean module is used. Never use a candidate checkout,
 * candidate lakefile, candidate executable, or candidate-selected verifier here. */
export async function admit(update:Update,envelope:Envelope|null,cfg:PublicationConfig,
  facts:{fresh:boolean;fastForward:boolean;now:number}):Promise<{allow:boolean;reason:string}>{
  const cryptographic=envelope?evidence(envelope,cfg):{signatureValid:false,authorityVerified:false,checksVerified:false};
  const p=envelope?.payload;
  const permit=p?`some { update := ${leanUpdate(p.update)}, issuedAt := ${p.issuedAt}, expiresAt := ${p.expiresAt} }`:'none';
  const e={...cryptographic,fresh:facts.fresh,fastForward:facts.fastForward};
  const source=`import Vjs.Publication\nopen Vjs.Publication\n#eval match admit ${leanUpdate(update)} (${permit}) { ${Object.entries(e).map(([k,v])=>k+' := '+v).join(', ')} } ${facts.now} ${cfg.maxLifetime} with\n| none => "ALLOW"\n| some reason => "DENY:" ++ reprStr reason\n`;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-publication-'));
  try{
    const file=path.join(dir,'Admission.lean');fs.writeFileSync(file,source,{mode:0o600});
    // Git's receive quarantine must stay available for object extraction, but
    // must not redirect Lake's own repository/toolchain discovery.
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')&&!k.startsWith('LEAN_')&&!k.startsWith('LAKE_')));
    const r=await execa('lake',['env','lean',file],{cwd:cfg.leanDirectory,env,extendEnv:false,timeout:30000,reject:false});
    if(r.exitCode!==0) return {allow:false,reason:'Publication kernel unavailable or verification failed'};
    const output=r.stdout.trim();
    if(output==='"ALLOW"')return {allow:true,reason:'verified publication permit'};
    return {allow:false,reason:output.startsWith('"DENY:')?output:'Publication kernel returned no valid verdict'};
  }catch{return {allow:false,reason:'Publication kernel unavailable or verification failed'};}
  finally{fs.rmSync(dir,{recursive:true,force:true});}
}
