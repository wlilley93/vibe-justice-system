import {it,expect} from 'vitest';
import crypto from 'node:crypto';
import {createOriginalArchive} from '../src/publication/projectionArchive.js';
import {createOpinionCustody,opinionCustodyAssets,validateOpinionDisposition} from '../src/publication/opinionCustody.js';
import {verifyHistoricalAuthorityPreservation} from '../src/publication/historicalAuthority.js';
const digest=(b:Uint8Array)=>crypto.createHash('sha256').update(b).digest('hex');
function fixture(){
 const opinions=[1,2,3].map(n=>({path:'archive/v2/lawpack/judgments/private-'+n+'-opinion.md',bytes:Buffer.from('private citation '+n)}));
 const anchors=['statutes/08-computer-first-realm.yaml','statutes/09-consolidation-framework.yaml','statutes/10-assented-record-protection.yaml','provenance/founding/COMMENCEMENT-V2-0001.yaml','provenance/founding/COMMENCEMENT-V2-0002.yaml'].map(p=>({path:'archive/v2/lawpack/'+p,bytes:Buffer.from('original law')}));
 const source=createOriginalArchive([...opinions,...anchors],{actor:'test',custodian:'test',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'});
 const selection=opinions.map((f,i)=>({id:'OPINION-'+String(i+1).repeat(64),sourcePath:f.path,sha256:digest(f.bytes),projectedPath:'archive/v2/lawpack/judgments/label-'+i+'-opinion.md',projectedSha256:digest(Buffer.from('rewritten '+i))}));
 const manifest=createOpinionCustody(selection,source.archive,source.inventory,source.digest);
 const candidate=new Map([...anchors.map(f=>[f.path,f.bytes] as const),...Object.entries(opinionCustodyAssets(manifest)).map(([p,s])=>[p,Buffer.from(s)] as const)]);
 return {...source,selection,manifest,candidate,opinions};
}
const check=(f:ReturnType<typeof fixture>)=>verifyHistoricalAuthorityPreservation(f.archive,f.inventory,f.digest,f.candidate,{selection:f.selection,manifest:f.manifest});
it('accepts exactly three withheld opinions and preserves all other historical records',()=>{
 const f=fixture();expect(check(f)).toMatchObject({files:8,withheld:3,assentCertified:false});
 expect(()=>verifyHistoricalAuthorityPreservation(f.archive,f.inventory,f.digest,f.candidate)).toThrow('omitted');
 expect(JSON.stringify(opinionCustodyAssets(f.manifest))).not.toContain('private-1-opinion');
});
it.each(['original path','projected path','original bytes elsewhere','rewritten bytes elsewhere','missing notice','changed notice','manifest digest','extra public field','other law omitted','other law changed'])('rejects %s',change=>{
 const f=fixture(),entry=f.selection[0],notice='archive/v2/custody/'+entry.id+'.md';
 if(change==='original path')f.candidate.set(entry.sourcePath,Buffer.from('anything'));
 if(change==='projected path')f.candidate.set(entry.projectedPath,Buffer.from('anything'));
 if(change==='original bytes elsewhere')f.candidate.set('other.txt',f.opinions[0].bytes);
 if(change==='rewritten bytes elsewhere')f.candidate.set('other.txt',Buffer.from('rewritten 0'));
 if(change==='missing notice')f.candidate.delete(notice);
 if(change==='changed notice')f.candidate.set(notice,Buffer.from('Authoritative opinion'));
 if(change==='manifest digest')f.manifest.entries[0].sha256='f'.repeat(64);
 if(change==='extra public field')Object.assign(f.manifest.entries[0],{sourcePath:entry.sourcePath});
 if(change==='other law omitted')f.candidate.delete('archive/v2/lawpack/statutes/08-computer-first-realm.yaml');
 if(change==='other law changed')f.candidate.set('archive/v2/lawpack/statutes/08-computer-first-realm.yaml',Buffer.from('changed'));
 expect(()=>check(f)).toThrow();
});
it.each(['wrong original','duplicate','two opinions','four opinions','statute selection'])('rejects invalid private selection: %s',change=>{
 const f=fixture();
 if(change==='wrong original')f.selection[0].sha256='e'.repeat(64);
 if(change==='duplicate')f.selection[1]={...f.selection[0]};
 if(change==='two opinions')f.selection.pop();
 if(change==='four opinions')f.selection.push({...f.selection[0]});
 if(change==='statute selection')f.selection[0].sourcePath='archive/v2/lawpack/statutes/08-computer-first-realm.yaml';
 expect(()=>createOpinionCustody(f.selection,f.archive,f.inventory,f.digest)).toThrow();
});
