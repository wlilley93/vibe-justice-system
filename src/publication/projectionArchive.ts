import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {z} from 'zod';
import {hash} from '../adjudication/types.js';
import {assertLockHeld} from '../lock.js';

const Digest=z.string().regex(/^[a-f0-9]{64}$/);
const Relative=z.string().min(1).refine(s=>!/[\\\x00-\x1f]/.test(s)&&!s.split('/').some(p=>!p||p==='.'||p==='..'));
const Named=z.string().min(1).refine(s=>s.trim().length>0);
const Inventory=z.array(z.object({path:Relative,sha256:Digest}).strict()).min(1);
export type OriginalInventory=z.infer<typeof Inventory>;
export const OriginalArchiveSchema=z.object({version:z.literal(1),actor:Named,custodian:Named,
 sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),createdAt:z.string().datetime(),
 files:z.array(z.object({path:Relative,sha256:Digest,base64:z.string()}).strict()).min(1),
}).strict();
export type OriginalArchive=z.infer<typeof OriginalArchiveSchema>;
const byteDigest=(bytes:Uint8Array)=>crypto.createHash('sha256').update(bytes).digest('hex');

/** The inventory and digest must come from the trusted source snapshot, not from
 * an untrusted archive. Actor/custodian fields identify claims; they do not grant
 * authority or attest that a service has been commissioned. */
export function validateOriginalArchive(input:unknown,expected:OriginalInventory,expectedDigest:string):OriginalArchive{
 const archive=OriginalArchiveSchema.parse(input),inventory=Inventory.parse(expected),seen=new Set<string>();
 Digest.parse(expectedDigest);
 if(hash(archive)!==expectedDigest)throw new Error('Original archive digest mismatch');
 const sources=new Map(inventory.map(e=>[e.path,e.sha256]));
 if(sources.size!==inventory.length)throw new Error('Duplicate original inventory path');
 for(const entry of archive.files){
  if(seen.has(entry.path))throw new Error('Duplicate archived path');seen.add(entry.path);
  const bytes=Buffer.from(entry.base64,'base64');
  if(bytes.toString('base64')!==entry.base64||byteDigest(bytes)!==entry.sha256)throw new Error('Original bytes or digest changed');
  if(sources.get(entry.path)!==entry.sha256)throw new Error('Archived file does not match original inventory');
 }
 if(seen.size!==sources.size)throw new Error('Original archive omits inventory files');
 return archive;
}

/** Snapshot supplied byte buffers without rewriting or decoding original files. */
export function createOriginalArchive(files:readonly {path:string;bytes:Uint8Array}[],metadata:Omit<OriginalArchive,'version'|'files'>){
 const entries=files.map(f=>({path:f.path,sha256:byteDigest(f.bytes),base64:Buffer.from(f.bytes).toString('base64')})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const archive=OriginalArchiveSchema.parse({...metadata,version:1,files:entries});
 const inventory=entries.map(({path,sha256})=>({path,sha256})),digest=hash(archive);
 return {archive:validateOriginalArchive(archive,inventory,digest),inventory,digest};
}

function privateDirectory(directory:string){
 const stat=fs.lstatSync(directory);
 if(!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.uid!==process.getuid?.())throw new Error('Protected original archive directory required');
}
export function readOriginalArchive(directory:string,digest:string,inventory:OriginalInventory):OriginalArchive{
 privateDirectory(directory);Digest.parse(digest);const file=path.join(directory,digest+'.json'),stat=fs.lstatSync(file);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o277)!==0||stat.uid!==process.getuid?.())throw new Error('Immutable private original archive required');
 return validateOriginalArchive(JSON.parse(fs.readFileSync(file,'utf8')),inventory,digest);
}

/** Under the source jurisdiction lock, publish one complete private archive by
 * exclusive hard link. Interrupted staging is never a committed archive, and
 * an existing digest is verified rather than overwritten. No original is deleted. */
export function persistOriginalArchive(directory:string,input:unknown,inventory:OriginalInventory,digest:string){
 assertLockHeld();privateDirectory(directory);const archive=validateOriginalArchive(input,inventory,digest);
 const target=path.join(directory,digest+'.json'),temp=path.join(directory,'.staging-'+crypto.randomBytes(16).toString('hex'));
 const fd=fs.openSync(temp,'wx',0o600);
 try{
  fs.writeFileSync(fd,JSON.stringify(archive)+'\n');fs.fchmodSync(fd,0o400);fs.fsyncSync(fd);
 }finally{fs.closeSync(fd);}
 try{
  try{fs.linkSync(temp,target);}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  const dir=fs.openSync(directory,'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
  return readOriginalArchive(directory,digest,inventory);
 }finally{fs.unlinkSync(temp);}
}
