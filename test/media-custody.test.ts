import {it,expect} from 'vitest';import fs from 'node:fs';
import {createOriginalArchive} from '../src/publication/projectionArchive.js';
import {createMediaCustody,validateMediaCustody,mediaCustodyAssets,validateMediaDisposition} from '../src/publication/mediaCustody.js';
const html=fs.readFileSync(new URL('./fixtures/media-gazette.html',import.meta.url),'utf8');
function fixture(){
 const original=Buffer.from('%PDF-original immutable authority'),selection=[{id:'ACT-1',path:'archive/v1/pdfs/original.pdf'}];
 const captured=createOriginalArchive([{path:selection[0].path,bytes:original}],{actor:'Codex migration agent',custodian:'Codex migration agent',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'});
 const manifest=createMediaCustody(selection,captured.archive,captured.inventory,captured.digest,'Codex migration agent');
 const files=new Map(Object.entries(mediaCustodyAssets(manifest,html)).map(([name,text])=>[name,Buffer.from(text)]));return {original,selection,captured,manifest,files};
}
it('binds every omitted ID to its exact private original and supplementary notice',()=>{
 const f=fixture();expect(()=>validateMediaDisposition(f.manifest,f.selection,f.captured.archive,f.captured.inventory,f.captured.digest,html,f.files)).not.toThrow();
 expect(f.files.get('archive/v1/custody/ACT-1.html')!.toString()).toContain('not an authoritative original');expect(f.manifest.entries[0].status).toBe('private-custody');
 expect(Buffer.from(f.captured.archive.files[0].base64,'base64')).toEqual(f.original);
});
it.each(['digest','missing entry','extra entry','source path','notice path','custodian','source commit','archive digest'])(
 'rejects unsupported custody inventory: %s',change=>{
 const f=fixture(),m=structuredClone(f.manifest);
 if(change==='digest')m.entries[0].sha256='0'.repeat(64);
 if(change==='missing entry')m.entries=[];
 if(change==='extra entry')m.entries.push({...m.entries[0],id:'ACT-2'});
 if(change==='source path')m.entries[0].sourcePath='archive/v1/pdfs/other.pdf';
 if(change==='notice path')m.entries[0].notice='https://outside.invalid';
 if(change==='custodian')(m as any).custodian='unrecorded actor';
 if(change==='source commit')m.sourceCommit='b'.repeat(40);
 if(change==='archive digest')m.archiveDigest='b'.repeat(64);
 expect(()=>validateMediaCustody(m,f.selection,f.captured.archive,f.captured.inventory,f.captured.digest)).toThrow();
});
it.each(['original path','renamed bytes','missing notice','rewritten notice','changed navigation'])(
 'rejects an unsafe public disposition: %s',change=>{
 const f=fixture();
 if(change==='original path')f.files.set(f.selection[0].path,Buffer.from('stub pretending to be a PDF'));
 if(change==='renamed bytes')f.files.set('other.pdf',f.original);
 if(change==='missing notice')f.files.delete('archive/v1/custody/ACT-1.html');
 if(change==='rewritten notice')f.files.set('archive/v1/custody/ACT-1.html',Buffer.from('Authoritative original'));
 if(change==='changed navigation')f.files.set('archive/v1/law.html',Buffer.from(html));
 expect(()=>validateMediaDisposition(f.manifest,f.selection,f.captured.archive,f.captured.inventory,f.captured.digest,html,f.files)).toThrow();
});
it.each(['present','missing','tampered'])('restricted navigation never falls through to the original PDF: %s',state=>{
 const f=fixture(),candidate=f.files.get('archive/v1/law.html')!.toString();
 const start=candidate.indexOf('function render() {')+'function render() {'.length,end=candidate.indexOf('  // a record with a PDF reads');
 const page={innerHTML:''},document={title:'',getElementById:()=>page};
 const data=structuredClone(f.manifest);if(state==='tampered')data.entries[0].sha256='0'.repeat(64);
 const render=new Function('window','location','byId','document','esc',candidate.slice(start,end)+'throw new Error("fell through to PDF");');
 render(state==='missing'?{}:{VJS_MEDIA_CUSTODY:data},{hash:'#ACT-1'},new Map([['ACT-1',{id:'ACT-1',title:'Original title',pdf:'original.pdf'}]]),document,(s:string)=>s);
 expect(page.innerHTML).toContain('Restricted archive access');expect(page.innerHTML).not.toContain('iframe');
 if(state==='present')expect(page.innerHTML).toContain('not an authoritative original');else expect(page.innerHTML).toContain('custody record is unavailable');
});

it('rejects applying a custody overlay to an already projected Gazette',()=>{
 const f=fixture();expect(()=>mediaCustodyAssets(f.manifest,f.files.get('archive/v1/law.html')!.toString())).toThrow('already has a custody overlay');
});
