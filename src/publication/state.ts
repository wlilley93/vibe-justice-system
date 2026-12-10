import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
const StateSchema=z.object({used:z.array(z.string()),revoked:z.array(z.string())}).strict();
export type State=z.infer<typeof StateSchema>;
export function readState(dir:string):State {
  const file=path.join(dir,'permits.json');
  return fs.existsSync(file)?StateSchema.parse(JSON.parse(fs.readFileSync(file,'utf8'))):{used:[],revoked:[]};
}
export function saveState(dir:string,state:State){
  const target=path.join(dir,'permits.json'),temp=target+'.tmp';
  const fd=fs.openSync(temp,'w',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(state)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  fs.renameSync(temp,target);
  const directory=fs.openSync(dir,'r');try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
}
export async function locked<T>(dir:string,fn:()=>Promise<T>):Promise<T>{
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const lock=path.join(dir,'receive.lock');
  // Fail closed on contention or interruption. Recover only after the supervisor
  // confirms no receiver is running; never steal a live authorization lock.
  fs.mkdirSync(lock);
  try{return await fn();}finally{fs.rmdirSync(lock);}
}
export async function revoke(dir:string,id:string){
  if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Invalid permit ID');
  await locked(dir,async()=>{const state=readState(dir);if(!state.revoked.includes(id))state.revoked.push(id);saveState(dir,state);});
}
