import crypto from 'node:crypto';
import {z} from 'zod';
import {validateOriginalArchive,type OriginalInventory} from './projectionArchive.js';
const byteDigest=(bytes:Uint8Array)=>crypto.createHash('sha256').update(bytes).digest('hex');
const Digest=z.string().regex(/^[a-f0-9]{64}$/),Id=z.string().regex(/^[A-Z][A-Z0-9-]*$/);
const SourcePath=z.string().regex(/^archive\/v1\/pdfs\/[^/\\]+\.pdf$/);
export const MediaSelectionSchema=z.array(z.object({id:Id,path:SourcePath}).strict()).min(1);
export type MediaSelection=z.infer<typeof MediaSelectionSchema>;
export const MediaCustodySchema=z.object({version:z.literal(1),kind:z.literal('supplementary-custody-inventory'),
 authority:z.literal('[2026] VJS 13'),custodian:z.literal('Codex migration agent'),sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),archiveDigest:Digest,
 entries:z.array(z.object({id:Id,sourcePath:SourcePath,sha256:Digest,status:z.literal('private-custody'),notice:z.string()}).strict()).min(1),
}).strict();
export type MediaCustody=z.infer<typeof MediaCustodySchema>;
export function validateMediaCustody(input:unknown,selection:MediaSelection,archiveInput:unknown,inventory:OriginalInventory,archiveDigest:string):MediaCustody{
 const manifest=MediaCustodySchema.parse(input),selected=MediaSelectionSchema.parse(selection),archive=validateOriginalArchive(archiveInput,inventory,archiveDigest);
 if(manifest.archiveDigest!==archiveDigest||manifest.sourceCommit!==archive.sourceCommit)throw new Error('Media custody source binding changed');
 const ids=new Set(selected.map(e=>e.id)),paths=new Set(selected.map(e=>e.path));
 if(ids.size!==selected.length||paths.size!==selected.length||manifest.entries.length!==selected.length)throw new Error('Media custody inventory is not one-to-one');
 const originals=new Map(archive.files.map(f=>[f.path,f.sha256])),seen=new Set<string>();
 for(const entry of manifest.entries){
  const expected=selected.find(e=>e.id===entry.id);
  if(!expected||seen.has(entry.id)||entry.sourcePath!==expected.path||entry.sha256!==originals.get(expected.path))throw new Error('Media notice has no exact original preimage');
  if(entry.notice!=='custody/'+entry.id+'.html')throw new Error('Invalid custody notice locator');seen.add(entry.id);
 }
 return manifest;
}
export function createMediaCustody(selection:MediaSelection,archiveInput:unknown,inventory:OriginalInventory,archiveDigest:string,custodian:string):MediaCustody{
 const archive=validateOriginalArchive(archiveInput,inventory,archiveDigest),selected=MediaSelectionSchema.parse(selection);
 const manifest={version:1,kind:'supplementary-custody-inventory',authority:'[2026] VJS 13',custodian,sourceCommit:archive.sourceCommit,archiveDigest,
 entries:selected.map(e=>({id:e.id,sourcePath:e.path,sha256:archive.files.find(f=>f.path===e.path)?.sha256,status:'private-custody',notice:'custody/'+e.id+'.html'}))};
 return validateMediaCustody(manifest,selected,archive,inventory,archiveDigest);
}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function renderMediaNotice(manifestInput:MediaCustody,id:string):string{
 const manifest=MediaCustodySchema.parse(manifestInput),entry=manifest.entries.find(e=>e.id===id);if(!entry)throw new Error('Unknown custody document');
 return '<!doctype html>\n<html lang="en"><meta charset="utf-8"><title>Restricted archive access — '+escape(id)+'</title><main><h1>Restricted archive access</h1><p>Supplementary custody notice — not an authoritative original.</p><dl><dt>Document ID</dt><dd>'+escape(id)+'</dd><dt>Original SHA-256</dt><dd>'+entry.sha256+'</dd><dt>Status</dt><dd>Private custody</dd><dt>Custodian</dt><dd>'+escape(manifest.custodian)+'</dd></dl><p>The original document is retained byte-for-byte in private custody. This notice does not rewrite or replace its citation, holding or authority.</p><p>Recorded under [2026] VJS 13. No publication permit or waiver is granted.</p></main></html>\n';
}

/** Produce supplementary assets and a navigation overlay in a candidate copy.
 * The original PDFs are selected for private retention, never overwritten.
 * The archived Gazette JSON and JavaScript retain their original legal metadata. */
export function mediaCustodyAssets(manifestInput:MediaCustody,sourceHtml:string):Record<string,string>{
 const manifest=MediaCustodySchema.parse(manifestInput);
 if(sourceHtml.includes('custody-data.js')||sourceHtml.includes('VJS_MEDIA_CUSTODY')||sourceHtml.includes('expectedCustody'))throw new Error('Gazette already has a custody overlay; use the preserved original template');
 const script='<script src="gazette-data.js"></script>',anchor="  // a record with a PDF reads as its PDF, under the Gazette's chrome; court";
 if(sourceHtml.split(script).length!==2||sourceHtml.split(anchor).length!==2)throw new Error('Unrecognized Gazette navigation template');
 const guard=`  const expectedCustody = ${JSON.stringify(manifest.entries)}.find(entry => entry.id === d.id);
  if (expectedCustody) {
    const custody = window.VJS_MEDIA_CUSTODY?.entries?.find(entry => entry.id === d.id);
    if (!custody || custody.sha256 !== expectedCustody.sha256 || custody.notice !== expectedCustody.notice || custody.status !== 'private-custody') {
      page.innerHTML = '<main><h1>Restricted archive access</h1><p>The custody record is unavailable. The original document is not served.</p></main>';
      return;
    }
    page.innerHTML = '<main><h1>Restricted archive access</h1><p>Supplementary custody notice — not an authoritative original.</p><p>Document: ' + esc(d.id) + '</p><p>Original SHA-256: ' + esc(custody.sha256) + '</p><p>The original is retained byte-for-byte in private custody. Its citation, holding and authority are unchanged.</p><p><a href="' + esc(custody.notice) + '">View custody record</a></p></main>';
    return;
  }

`;
 const assets:Record<string,string>={'archive/v1/custody-inventory.json':JSON.stringify(manifest,null,2)+'\n',
 'archive/v1/custody-data.js':'window.VJS_MEDIA_CUSTODY = '+JSON.stringify(manifest).replace(/</g,()=>String.fromCharCode(92)+'u003c')+';\n',
 'archive/v1/law.html':sourceHtml.replace(script,script+'\n<script src="custody-data.js"></script>').replace(anchor,guard+anchor)};
 for(const entry of manifest.entries)assets['archive/v1/'+entry.notice]=renderMediaNotice(manifest,entry.id);
 return assets;
}

/** The public candidate must contain exactly the generated supplementary assets
 * and must not expose the original bytes, including under another filename. */
export function validateMediaDisposition(manifestInput:unknown,selection:MediaSelection,archiveInput:unknown,inventory:OriginalInventory,archiveDigest:string,sourceHtml:string,publicFiles:ReadonlyMap<string,Uint8Array>):void{
 const manifest=validateMediaCustody(manifestInput,selection,archiveInput,inventory,archiveDigest),assets=mediaCustodyAssets(manifest,sourceHtml),privateDigests=new Set(manifest.entries.map(e=>e.sha256));
 for(const [name,text]of Object.entries(assets)){
  const bytes=publicFiles.get(name);if(!bytes||!Buffer.from(bytes).equals(Buffer.from(text)))throw new Error('Custody notice or navigation changed');
 }
 for(const entry of manifest.entries)if(publicFiles.has(entry.sourcePath))throw new Error('Private original remains publicly addressable');
 for(const bytes of publicFiles.values())if(privateDigests.has(byteDigest(bytes)))throw new Error('Private original bytes remain public');
}
