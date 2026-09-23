import crypto from 'node:crypto';
import {execa} from 'execa';
import {createOriginalArchive,type OriginalArchive} from './projectionArchive.js';

/** Read every regular file from an exact committed tree, never the checkout.
 * The protected caller selects the repository and trusted commit. No hooks,
 * filters, replacements, export attributes or caller-selected file subsets apply. */
export async function acquireOriginalSnapshot(repository:string,metadata:Omit<OriginalArchive,'version'|'files'>){
 if(!/^[a-f0-9]{40}$/.test(metadata.sourceCommit))throw new Error('Exact source commit required');
 const env={PATH:'/usr/bin:/bin',HOME:'/var/empty',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'};
 const args=['-C',repository,'--no-replace-objects'];
 const git=(a:string[])=>execa('/usr/bin/git',[...args,...a],{env,extendEnv:false,timeout:30000});
 const resolved=await git(['rev-parse','--verify',metadata.sourceCommit+'^{commit}']);
 if(resolved.stdout.trim()!==metadata.sourceCommit)throw new Error('Source commit mismatch');
 const tree=(await git(['rev-parse','--verify',metadata.sourceCommit+'^{tree}'])).stdout.trim();
 const listing=await execa('/usr/bin/git',[...args,'ls-tree','-rz','--full-tree',metadata.sourceCommit],{env,extendEnv:false,encoding:'buffer',maxBuffer:8*1024*1024,timeout:30000});
 const entries=new TextDecoder('utf-8',{fatal:true}).decode(listing.stdout).split('\0').filter(Boolean).map(line=>{
  const m=line.match(/^(100644|100755) blob ([a-f0-9]{40})\t([\s\S]+)$/);
  if(!m)throw new Error('Unsupported source link or submodule');
  return {oid:m[2],path:m[3]};
 });
 const result=await execa('/usr/bin/git',[...args,'cat-file','--batch'],{env,extendEnv:false,input:entries.map(e=>e.oid+'\n').join(''),encoding:'buffer',stripFinalNewline:false,maxBuffer:128*1024*1024,timeout:30000});
 const data=Buffer.from(result.stdout);let offset=0;
 const files=entries.map(entry=>{
  const end=data.indexOf(10,offset);if(end<0)throw new Error('Incomplete source object');
  const header=data.subarray(offset,end).toString('ascii').match(/^([a-f0-9]{40}) blob (\d+)$/);
  if(!header||header[1]!==entry.oid)throw new Error('Source object mismatch');
  const size=Number(header[2]);offset=end+1;
  if(!Number.isSafeInteger(size)||offset+size>=data.length||data[offset+size]!==10)throw new Error('Incomplete source bytes');
  const bytes=data.subarray(offset,offset+size);offset+=size+1;
  const oid=crypto.createHash('sha1').update(Buffer.from('blob '+size+'\0')).update(bytes).digest('hex');
  if(oid!==entry.oid)throw new Error('Source blob digest mismatch');
  return {path:entry.path,bytes};
 });
 if(offset!==data.length)throw new Error('Unexpected source bytes');
 return {...createOriginalArchive(files,metadata),tree};
}
