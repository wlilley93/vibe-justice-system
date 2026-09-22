import fs from 'node:fs';
import path from 'node:path';
import {execa} from 'execa';
import {UpdateSchema,type Update} from './permit.js';

/** Build a byte-exact tree archive without export-ignore, export-subst, smudge
 * filters, checkout hooks or line-ending conversion. Unsupported links fail closed.
 * mirror and directory are protected runner paths; directory must be a fresh job. */
export async function exactArchive(mirror:string,directory:string,input:Update):Promise<string>{
 const update=UpdateSchema.parse(input),env={PATH:'/usr/bin:/bin',HOME:'/var/empty',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'};
 const git=(args:string[])=>execa('/usr/bin/git',['--git-dir',mirror,'--no-replace-objects',...args],{env,extendEnv:false,timeout:30000});
 const commit=await git(['rev-parse','--verify',update.head+'^{commit}']),tree=await git(['rev-parse','--verify',update.head+'^{tree}']);
 if(commit.stdout.trim()!==update.head||tree.stdout.trim()!==update.tree)throw new Error('Candidate object binding mismatch');
 const listing=await execa('/usr/bin/git',['--git-dir',mirror,'--no-replace-objects','ls-tree','-rz','--full-tree',update.head],{env,extendEnv:false,encoding:'buffer',maxBuffer:8*1024*1024});
 const decoded=new TextDecoder('utf-8',{fatal:true}).decode(listing.stdout);
 const entries=decoded.split('\0').filter(Boolean).map(line=>{
  const m=line.match(/^(100644|100755) blob ([a-f0-9]{40})\t([\s\S]+)$/);
  if(!m)throw new Error('Unsupported link or tree entry requires separate review');
  const filename=m[3];
  if(filename.startsWith('/')||filename.split('/').some(p=>!p||p==='.'||p==='..'||p.toLowerCase()==='.git'))throw new Error('Unsafe tree path');
  return {mode:m[1]==='100755'?0o755:0o644,oid:m[2],filename};
 });
 const objects=await execa('/usr/bin/git',['--git-dir',mirror,'--no-replace-objects','cat-file','--batch'],{env,extendEnv:false,input:entries.map(e=>e.oid+'\n').join(''),encoding:'buffer',stripFinalNewline:false,maxBuffer:128*1024*1024,timeout:30000});
 const bytes=Buffer.from(objects.stdout),destination=path.join(directory,'tree');fs.mkdirSync(destination);let offset=0;
 for(const e of entries){
  const end=bytes.indexOf(10,offset);if(end<0)throw new Error('Incomplete object header');
  const header=bytes.subarray(offset,end).toString('ascii').match(/^([a-f0-9]{40}) blob (\d+)$/);
  if(!header||header[1]!==e.oid)throw new Error('Unexpected object content');
  const size=Number(header[2]);offset=end+1;
  if(!Number.isSafeInteger(size)||offset+size>=bytes.length||bytes[offset+size]!==10)throw new Error('Incomplete object content');
  const target=path.join(destination,e.filename);fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,bytes.subarray(offset,offset+size),{flag:'wx',mode:e.mode});offset+=size+1;
 }
 if(offset!==bytes.length)throw new Error('Unexpected trailing object content');
 const archive=path.join(directory,'candidate.tar');
 await execa('/usr/bin/tar',['--no-xattrs','--no-acls','-cf',archive,'-C',destination,'.'],{env:{...env,COPYFILE_DISABLE:'1'},extendEnv:false,timeout:30000});
 fs.chmodSync(archive,0o444);return archive;
}
