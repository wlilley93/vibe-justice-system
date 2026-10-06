// Called under the jurisdiction lock. The journal is durable before any ledger,
// payload, record or citator mutation; interrupted transactions roll back on recovery.
import fs from 'node:fs';
import path from 'node:path';
import { R, configFile } from '../paths.js';

// Jellytot: a Lean-free scope never files into law/ (rulings go to .justice/ and record/ only),
// and its law/ is the shared statute book (a symlink, or ORG's real folder holding the law/lxb
// link to Lexby). So law/ is not part of a Lean-free jurisdiction's filing snapshot.
function sharedLawLink(relative:string):boolean{
  if(relative!=='law')return false;
  try{return JSON.parse(fs.readFileSync(configFile(),'utf8'))?.jellytot?.leanAndGate===false;}catch{return false;}
}

const roots = ['.justice', 'record', 'law', 'lean/Vjs/Book.lean', 'lean/Vjs/Examples.lean'];
const journal = () => R('.court','filing-journal.json');
let depth = 0;
export function atomicJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temp=file+'.'+process.pid+'.tmp';
  const fd=fs.openSync(temp,'w',0o600);
  try { fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fs.fsyncSync(fd); } finally {fs.closeSync(fd);}
  fs.renameSync(temp,file);
  const dir=fs.openSync(path.dirname(file),'r');
  try {fs.fsyncSync(dir);} finally {fs.closeSync(dir);}
}
function snapshot(): Record<string,string> {
  const files:Record<string,string>={};
  const visit=(relative:string)=>{
    const file=R(relative);if(!fs.existsSync(file))return;
    if(sharedLawLink(relative))return;
    const stat=fs.lstatSync(file);
    if(stat.isSymbolicLink())throw new Error('Filing transaction cannot follow symlinks: '+relative);
    if(stat.isDirectory())for(const name of fs.readdirSync(file))visit(path.join(relative,name));
    else files[relative]=fs.readFileSync(file).toString('base64');
  };
  roots.forEach(visit);return files;
}
function syncFiles(){
  const directories=new Set<string>([R()]);
  for(const relative of Object.keys(snapshot())){
    const fd=fs.openSync(R(relative),'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    let dir=path.dirname(R(relative));
    while(dir!==R()&&!directories.has(dir)){directories.add(dir);dir=path.dirname(dir);}
  }
  for(const directory of [...directories].sort((a,b)=>b.length-a.length)){
    const fd=fs.openSync(directory,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  }
}
function restore(files:Record<string,string>) {
  for(const relative of Object.keys(files))if(!roots.some(root=>relative===root||relative.startsWith(root+'/'))||relative.split('/').includes('..'))throw new Error('Invalid journal path');
  for(const relative of Object.keys(snapshot()))if(!Object.hasOwn(files,relative))fs.rmSync(R(relative));
  for(const [relative,data] of Object.entries(files)){
    if(!roots.some(root=>relative===root||relative.startsWith(root+'/'))||relative.split('/').includes('..'))throw new Error('Invalid journal path');
    fs.mkdirSync(path.dirname(R(relative)),{recursive:true});fs.writeFileSync(R(relative),Buffer.from(data,'base64'));
  }
  syncFiles();
}
export function recoverFilings(): void {
  if(depth||!fs.existsSync(journal()))return;
  const data=JSON.parse(fs.readFileSync(journal(),'utf8'));
  if(data.phase==='prepared')restore(data.before);
  else if(data.phase!=='committed')throw new Error('Unreadable filing journal');
  fs.rmSync(journal());
}
export function assertRecordReadable(): void {
  if(!depth&&fs.existsSync(journal())){
    const data=JSON.parse(fs.readFileSync(journal(),'utf8'));
    if(data.phase!=='committed')throw Object.assign(new Error('An interrupted or ongoing filing needs recovery under the jurisdiction lock'),{code:8});
  }
}
export async function filingTransaction<T>(operation:()=>Promise<T>):Promise<T>{
  if(depth)return operation();
  recoverFilings();const before=snapshot();
  atomicJson(journal(),{phase:'prepared',before});depth++;
  try{
    const result=await operation();
    syncFiles();
    atomicJson(journal(),{phase:'committed',before});fs.rmSync(journal());return result;
  }catch(error){restore(before);fs.rmSync(journal());throw error;}
  finally{depth--;}
}
