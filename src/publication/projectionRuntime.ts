import fs from 'node:fs';
import {z} from 'zod';
import {R,justice} from '../paths.js';
import {hash} from '../adjudication/types.js';
import {parseIndex} from '../court/store.js';
import {ProjectionIdentitySchema,projectionKeyResolver} from './projectionIdentity.js';
import {readOriginalArchive} from './projectionArchive.js';
const Digest=z.string().regex(/^[a-f0-9]{64}$/);
export const ProjectionMarkerSchema=z.object({version:z.literal(1),archiveDigest:Digest,privateArtifactDigest:Digest}).strict();
export const ProjectionPrivateSchema=z.object({version:z.literal(1),identity:ProjectionIdentitySchema,
 inventory:z.array(z.object({path:z.string(),sha256:Digest}).strict()).min(1)}).strict();

/** Resolve through committed public pins and protected private source custody.
 * No cache: corruption/removal must not turn a settled question into a new one.
 * Publication commissioning must provision both artifacts before the marker. */
export function projectionKeyAliases(query:string,publicKeys:readonly string[]):string[]{
 const markerPath=justice('projection.json');
 if(!fs.existsSync(markerPath)){
  if(query.startsWith('vjs-private-key:')||publicKeys.some(k=>k.startsWith('vjs-private-key:')))throw new Error('Projected court identity is unavailable');
  return [query];
 }
 const marker=ProjectionMarkerSchema.parse(JSON.parse(fs.readFileSync(markerPath,'utf8')));
 const directory=R('.court','projection'),dir=fs.lstatSync(directory);
 if(!dir.isDirectory()||dir.isSymbolicLink()||(dir.mode&0o077)!==0||dir.uid!==process.getuid?.())throw new Error('Protected projection directory required');
 const file=R('.court','projection',marker.privateArtifactDigest+'.json'),stat=fs.lstatSync(file);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.uid!==process.getuid?.())throw new Error('Protected projection identity required');
 const artifact=ProjectionPrivateSchema.parse(JSON.parse(fs.readFileSync(file,'utf8')));
 if(hash(artifact)!==marker.privateArtifactDigest)throw new Error('Projection identity digest mismatch');
 const archive=readOriginalArchive(R('.court','original-archives'),marker.archiveDigest,artifact.inventory);
 const index=archive.files.find(e=>e.path==='.justice/INDEX.md');if(!index)throw new Error('Original citator missing');
 const sourceKeys=parseIndex(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(index.base64,'base64'))).map(r=>r.questionKey);
 const publicLabels=publicKeys.filter(k=>k.startsWith('vjs-private-key:'));
 const resolver=projectionKeyResolver(sourceKeys,publicLabels,artifact.identity);
 const originals=new Set(sourceKeys);
 if(publicKeys.some(k=>originals.has(k)))throw new Error('Original key reintroduced into projected citator');
 const resolved=resolver.resolve(query);
 if(!resolved&&query.startsWith('vjs-private-key:'))throw new Error('Unknown projected identity');
 return resolved?[resolved,resolver.originalKey(resolved)!]:[query];
}

export function resolveProjectionKey(query:string,publicKeys:readonly string[]):string {return projectionKeyAliases(query,publicKeys)[0];}
