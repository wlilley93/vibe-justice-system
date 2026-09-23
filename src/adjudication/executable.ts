import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {hash} from './types.js';

const executableRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const extension=import.meta.url.endsWith('.ts')?'.ts':'.js';

/** Pin the implementation, not mutable case records or the jurisdiction's book.
 * Re-read bytes so edits without a declared version bump cannot retain authority.
 * Relative names allow an identical reviewed installation to move directories. */
export function executableDigest(directory=executableRoot):string {
 const files:Record<string,string>={};
 const walk=(relative:string)=>{
  const target=path.join(directory,relative),stat=fs.lstatSync(target);
  if(stat.isSymbolicLink())throw new Error('Executable links are unsupported');
  if(stat.isDirectory()){
   for(const name of fs.readdirSync(target).sort())walk(relative?relative+'/'+name:name);
  }else if(relative.endsWith(extension)){
   if(!stat.isFile())throw new Error('Invalid executable input');
   files[relative]=fs.readFileSync(target).toString('base64');
  }
 };
 walk('');
 if(!Object.keys(files).length)throw new Error('Executable inputs unavailable');
 for(const name of ['package.json','package-lock.json']){
  const file=path.join(directory,'..',name);
  if(fs.existsSync(file)){
   const stat=fs.lstatSync(file);
   if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Invalid executable dependency manifest');
   files['dependencies/'+name]=fs.readFileSync(file).toString('base64');
  }
 }
 return hash({version:1,node:process.versions.node,files});
}
