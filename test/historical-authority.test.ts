import {it,expect} from 'vitest';
import {createOriginalArchive} from '../src/publication/projectionArchive.js';
import {verifyHistoricalAuthorityPreservation as verify} from '../src/publication/historicalAuthority.js';
const prefix='archive/v2/lawpack/';
function fixture(){
 const paths=['statutes/08-computer-first-realm.yaml','statutes/09-consolidation-framework.yaml',
 'statutes/10-assented-record-protection.yaml','provenance/founding/COMMENCEMENT-V2-0001.yaml',
 'provenance/founding/COMMENCEMENT-V2-0002.yaml','provenance/assent/example.yaml','regulations/example.yaml'];
 const files=paths.map(p=>({path:prefix+p,bytes:Buffer.from('id: '+p+'\r\nassent_source: unresolved\r\n')}));
 const source=createOriginalArchive(files,{actor:'test',custodian:'test',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'});
 return {...source,candidate:new Map(files.map(f=>[f.path,f.bytes]))};
}
it('preserves all historical bytes without certifying claimed assent',()=>{
 const f=fixture();f.candidate.set('src/new.ts',Buffer.from('new implementation'));
 expect(verify(f.archive,f.inventory,f.digest,f.candidate)).toMatchObject({files:7,assentCertified:false});
});
it.each(['assent','provenance','regulation','line endings','omit','add','rename'])('rejects historical alteration: %s',change=>{
 const f=fixture(),p=prefix+'provenance/assent/example.yaml';
 if(change==='assent')f.candidate.set(p,Buffer.from('assent_source: sovereign_assent'));
 if(change==='provenance')f.candidate.set(prefix+'provenance/founding/COMMENCEMENT-V2-0001.yaml',Buffer.from('conditions: satisfied'));
 if(change==='regulation')f.candidate.set(prefix+'regulations/example.yaml',Buffer.from('amended'));
 if(change==='line endings')f.candidate.set(p,Buffer.from(f.candidate.get(p)!.toString().replaceAll('\r\n','\n')));
 if(change==='omit'||change==='rename')f.candidate.delete(p);
 if(change==='add'||change==='rename')f.candidate.set(prefix+'provenance/assent/new.yaml',Buffer.from('assent_source: sovereign_assent'));
 expect(()=>verify(f.archive,f.inventory,f.digest,f.candidate)).toThrow();
});
it('rejects a source missing the founding anchors even when its own digest validates',()=>{
 const f=fixture(),source=createOriginalArchive([{path:prefix+'unrelated.yaml',bytes:Buffer.from('x')}],{actor:'test',custodian:'test',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'});
 expect(()=>verify(source.archive,source.inventory,source.digest,f.candidate)).toThrow('required anchor');
});
it('rejects a candidate-supplied replacement archive against the trusted digest',()=>{
 const f=fixture(),altered=structuredClone(f.archive);altered.sourceCommit='b'.repeat(40);
 expect(()=>verify(altered,f.inventory,f.digest,f.candidate)).toThrow('digest mismatch');
});
