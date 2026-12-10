import crypto from 'node:crypto';
import {z} from 'zod';
import {validateOriginalArchive,type OriginalInventory} from './projectionArchive.js';
const Digest=z.string().regex(/^[a-f0-9]{64}$/);
const OpinionPath=z.string().regex(/^archive\/v2\/lawpack\/judgments\/[^/\\\x00-\x1f]+-opinion\.md$/);
const Selection=z.array(z.object({id:z.string().regex(/^OPINION-[a-f0-9]{64}$/),sourcePath:OpinionPath,
 sha256:Digest,projectedPath:OpinionPath,projectedSha256:Digest}).strict()).length(3);
/** Private selection fixed by the protected audit and standing VJS 14, never
 * accepted from candidate data. It deliberately contains private source paths. */
export type OpinionSelection=z.infer<typeof Selection>;
export interface OpinionDisposition {selection:OpinionSelection;manifest:unknown}
const Manifest=z.object({version:z.literal(1),kind:z.literal('supplementary-opinion-custody'),
 authority:z.literal('[2026] VJS 14'),custodian:z.literal('Codex migration agent'),
 sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),archiveDigest:Digest,
 entries:z.array(z.object({id:z.string().regex(/^OPINION-[a-f0-9]{64}$/),sha256:Digest,
 status:z.literal('private-custody')}).strict()).length(3)}).strict();
export type OpinionCustody=z.infer<typeof Manifest>;
export function createOpinionCustody(selection:OpinionSelection,input:unknown,inventory:OriginalInventory,archiveDigest:string):OpinionCustody{
 const archive=validateOriginalArchive(input,inventory,archiveDigest),selected=Selection.parse(selection);
 for(const key of ['id','sourcePath','sha256','projectedPath','projectedSha256'] as const)
  if(new Set(selected.map(e=>e[key])).size!==3)throw new Error('Ambiguous opinion custody selection');
 for(const entry of selected){
  if(archive.files.find(f=>f.path===entry.sourcePath)?.sha256!==entry.sha256)throw new Error('Opinion original does not match audit');
 }
 return Manifest.parse({version:1,kind:'supplementary-opinion-custody',authority:'[2026] VJS 14',
 custodian:'Codex migration agent',sourceCommit:archive.sourceCommit,archiveDigest,
 entries:selected.map(({id,sha256})=>({id,sha256,status:'private-custody'}))});
}
export function opinionCustodyAssets(input:OpinionCustody):Record<string,string>{
 const manifest=Manifest.parse(input),assets:Record<string,string>={};
 const root='archive/v2/custody/';
 assets[root+'inventory.json']=JSON.stringify(manifest,null,2)+'\n';
 assets[root+'README.md']='# Restricted historical opinions\n\nSupplementary custody index — not authoritative opinions. Originals are retained byte-for-byte in private custody under [2026] VJS 14. No publication permit or waiver is granted.\n\n'+manifest.entries.map(e=>'- ['+e.id+']('+e.id+'.md) — original SHA-256 '+e.sha256).join('\n')+'\n';
 for(const e of manifest.entries)assets[root+e.id+'.md']='# Restricted archive access\n\nSupplementary custody notice — not an authoritative original.\n\nDocument ID: '+e.id+'\n\nOriginal SHA-256: '+e.sha256+'\n\nStatus: private custody. Custodian: Codex migration agent.\n\nThe original opinion is retained byte-for-byte. This notice does not rewrite or replace its citation, holding, rank or authority. Recorded under [2026] VJS 14; no publication permit or waiver is granted.\n';
 return assets;
}
/** Checks this disposition only. The protected coordinator must additionally
 * verify standing authority, custody accessibility and the privacy boundary. */
export function validateOpinionDisposition(disposition:OpinionDisposition,input:unknown,inventory:OriginalInventory,archiveDigest:string,publicFiles:ReadonlyMap<string,Uint8Array>):Set<string>{
 const expected=createOpinionCustody(disposition.selection,input,inventory,archiveDigest);
 const manifest=Manifest.parse(disposition.manifest);
 if(JSON.stringify(manifest)!==JSON.stringify(expected))throw new Error('Opinion custody manifest changed');
 for(const [name,text] of Object.entries(opinionCustodyAssets(expected))){
  const bytes=publicFiles.get(name);if(!bytes||!Buffer.from(bytes).equals(Buffer.from(text)))throw new Error('Opinion custody notice changed or missing');
 }
 const digests=new Set(disposition.selection.flatMap(e=>[e.sha256,e.projectedSha256]));
 for(const e of disposition.selection)if(publicFiles.has(e.sourcePath)||publicFiles.has(e.projectedPath))throw new Error('Withheld opinion remains public');
 for(const bytes of publicFiles.values())if(digests.has(crypto.createHash('sha256').update(bytes).digest('hex')))throw new Error('Original or rewritten opinion bytes remain public');
 return new Set(disposition.selection.map(e=>e.sourcePath));
}
