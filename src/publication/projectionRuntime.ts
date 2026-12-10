import fs from 'node:fs';
import {z} from 'zod';
import {R,justice} from '../paths.js';
import {hash} from '../adjudication/types.js';
import {parseIndex,type Ruling} from '../court/store.js';
import type {BookEntry} from '../kernel/book.js';
import {PresentationSchema,presentationTransform} from './projectionPresentation.js';
import {ProjectionIdentitySchema,projectionKeyResolver} from './projectionIdentity.js';
import {readOriginalArchive} from './projectionArchive.js';
const Digest=z.string().regex(/^[a-f0-9]{64}$/);
export const ProjectionMarkerSchema=z.object({version:z.literal(1),archiveDigest:Digest,privateArtifactDigest:Digest}).strict();
export const ProjectionPrivateSchema=z.object({version:z.literal(1),identity:ProjectionIdentitySchema,
 inventory:z.array(z.object({path:z.string(),sha256:Digest}).strict()).min(1),
 presentation:z.object({plan:PresentationSchema,registeredHashes:z.array(Digest).min(1)}).strict().optional()}).strict();

/** Resolve through committed public pins and protected private source custody.
 * No cache: corruption/removal must not turn a settled question into a new one.
 * Publication commissioning must provision both artifacts before the marker. */
function loadProjection(publicKeys:readonly string[]){
 const markerPath=justice('projection.json');
 if(!fs.existsSync(markerPath)){
  if(publicKeys.some(k=>k.startsWith('vjs-private-key:')))throw new Error('Projected court identity is unavailable');
  return null;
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
 return {artifact,resolver};
}

export function projectionKeyAliases(query:string,publicKeys:readonly string[]):string[]{
 const loaded=loadProjection(publicKeys);
 if(!loaded){if(query.startsWith('vjs-private-key:'))throw new Error('Projected court identity is unavailable');return [query];}
 const {resolver}=loaded;
 const resolved=resolver.resolve(query);
 if(!resolved&&query.startsWith('vjs-private-key:'))throw new Error('Unknown projected identity');
 return resolved?[resolved,resolver.originalKey(resolved)!]:[query];
}

export function resolveProjectionKey(query:string,publicKeys:readonly string[]):string {return projectionKeyAliases(query,publicKeys)[0];}

interface ProjectionAuthority {
 spec:string;
 authorities:({citation:string;text:string}|{citation:string;entry:BookEntry;ruling:Ruling|null})[];
}
/** Case identity uses original representations of mapped metadata. Operative
 * authority, holdings, dates and status remain the current values, so genuine
 * authority changes still produce a new identity. All source pins are checked. */
export function canonicalProjectionAuthority<T extends ProjectionAuthority>(authority:T,publicKeys:readonly string[]):T{
 const loaded=loadProjection(publicKeys);if(!loaded)return authority;
 const {artifact,resolver}=loaded;
 const reverse=artifact.presentation?presentationTransform(artifact.identity,artifact.presentation).reverse:
  (text:string)=>text.replace(/vjs-private-key:[a-f0-9]{64}/g,label=>resolver.originalKey(label)??label);
 const result=structuredClone(authority);result.spec=reverse(result.spec);
 for(const item of result.authorities){
  if('text' in item)item.text=reverse(item.text);
  if('entry' in item){
   item.entry.title=reverse(item.entry.title);item.entry.summary=reverse(item.entry.summary);
   if(item.ruling){item.ruling.questionKey=reverse(item.ruling.questionKey);item.ruling.caseId=reverse(item.ruling.caseId);item.ruling.file=reverse(item.ruling.file);}
  }
 }
 return result;
}
