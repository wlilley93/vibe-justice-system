import crypto from 'node:crypto';
import {createPresentation} from '../src/publication/projectionPresentation.js';
import {projectCourtPresentation} from '../src/publication/projectionDocuments.js';
import {adjudicate,identify} from '../src/adjudication/coordinator.js';
import {CasePacketSchema,hash} from '../src/adjudication/types.js';
import {it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {projectionDocumentsFixture,provisionProjection} from './helpers/projection.js';
import {courtFromDocuments,projectCourtDocumentKeys} from '../src/publication/projectionDocuments.js';
import {createProjectionIdentity} from '../src/publication/projectionIdentity.js';
import {lookup,canonicalCourtKey} from '../src/court/store.js';import {root,setRoot} from '../src/paths.js';
let directory:string,prior:string,saved:Awaited<ReturnType<typeof provisionProjection>>,label:string;
beforeEach(async()=>{prior=root();directory=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-alias-'));setRoot(directory);
 const source=projectionDocumentsFixture(),identity=createProjectionIdentity(courtFromDocuments(source).rulings.map(r=>r.questionKey));label=identity.entries[0].label;
 saved=await provisionProjection(directory,source,projectCourtDocumentKeys(source,identity),identity);
 fs.writeFileSync(path.join(directory,'vjs.config.json'),JSON.stringify({provider:'mock',citationCourtCode:'TST',maxJsonRepairs:0}));
});
afterEach(()=>{setRoot(prior);fs.rmSync(directory,{recursive:true,force:true});});
it('resolves original and opaque keys to the same current ruling while new keys remain distinct',()=>{
 expect(lookup('private:original')?.citation).toBe('[2026] TST 2');expect(lookup(label)).toEqual(lookup('private:original'));
 expect(canonicalCourtKey('private:original')).toBe(label);expect(canonicalCourtKey('new question')).toBe('new question');expect(lookup('new question')).toBeNull();
});
it.each(['missing marker','missing identity','altered identity','public identity','missing archive','altered archive','unknown public label','reintroduced original'])(
 'fails closed instead of reopening precedent: %s',change=>{
 if(change==='missing marker')fs.unlinkSync(path.join(directory,'.justice','projection.json'));
 if(change==='missing identity')fs.unlinkSync(saved.privateFile);
 if(change==='altered identity'){saved.artifact.identity.entries[0].original='different';fs.writeFileSync(saved.privateFile,JSON.stringify(saved.artifact));}
 if(change==='public identity')fs.chmodSync(saved.privateFile,0o644);
 if(change==='missing archive')fs.unlinkSync(saved.archiveFile);
 if(change==='altered archive'){fs.chmodSync(saved.archiveFile,0o600);fs.writeFileSync(saved.archiveFile,'{}');fs.chmodSync(saved.archiveFile,0o400);}
 if(change==='unknown public label')fs.appendFileSync(path.join(directory,'.justice','INDEX.md'),'| [2026] TST 3 | first-instance | vjs-private-key:'+ 'b'.repeat(64)+' | judgments/first-instance/3.md |\n');
 if(change==='reintroduced original')fs.appendFileSync(path.join(directory,'.justice','INDEX.md'),'| [2026] TST 3 | first-instance | private:original | judgments/first-instance/3.md |\n');
 expect(()=>lookup('private:original')).toThrow();expect(()=>lookup('new question')).toThrow();
});
it('refuses caller-invented reserved labels',()=>{expect(()=>lookup('vjs-private-key:'+'f'.repeat(64))).toThrow('Unknown projected');});
it('retains legacy lookup in jurisdictions without any projection',()=>{
 fs.unlinkSync(path.join(directory,'.justice','projection.json'));
 const source=projectionDocumentsFixture();for(const [name,text]of Object.entries(source))fs.writeFileSync(path.join(directory,name),text);
 expect(lookup('private:original')?.citation).toBe('[2026] TST 2');
});

it('returns a precedent without model calls for either spelling',async()=>{
 const packet={schemaVersion:1,question:'Repeat original question'};
 const traditional=async()=>{throw new Error('Must not call a model');};
 for(const key of ['private:original',label]){const result=await adjudicate(packet,key,{traditional});expect(result.status).toBe('resolved');expect(result.method).toBe('precedent');expect(result.key).toBe(label);}
});
it('checks historical original-key reservations even when the caller uses the opaque label',async()=>{
 const packet=CasePacketSchema.parse({schemaVersion:1,question:'Original structured question'}),packetHash=identify(packet).packetHash;
 const dir=path.join(directory,'.court','case-keys');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,hash('private:original')+'.json'),JSON.stringify({version:1,key:'private:original',packetHash}));
 expect((await adjudicate(packet,label)).status).toBe('resolved');
 await expect(adjudicate({...packet,question:'Different substantive question'},label)).rejects.toThrow('different structured record');
 await expect(adjudicate({...packet,question:'Different substantive question'},'private:original')).rejects.toThrow('different structured record');
});

it.each(['keys','presentation'])('preserves structured authority hashes through %s projection and detects real law changes',async mode=>{
 const source:Record<string,string>=projectionDocumentsFixture();
 source['.justice/book.json']=JSON.stringify([{year:2026,ordinal:2,slug:'ruling2',kind:'ruling',rule:{type:'free'},entrenched:false,supersedes:null,authority:{type:'sovereign'},title:'Ruling on private:original',summary:'Filed from ConfidentialMatter'}]);
 for(const name of Object.keys(source))source[name]=source[name].replaceAll('caseId: matter','caseId: ConfidentialMatter');
 fs.unlinkSync(path.join(directory,'.justice/projection.json'));
 for(const [name,text]of Object.entries(source))fs.writeFileSync(path.join(directory,name),text);
 const packet=CasePacketSchema.parse({schemaVersion:1,question:'A structured question',authorityRefs:['[2026] TST 2']});
 const original=identify(packet),identity=createProjectionIdentity(courtFromDocuments(source).rulings.map(r=>r.questionKey));
 const registeredHashes=[crypto.createHash('sha256').update('confidentialmatter').digest('hex')],presentation=mode==='presentation'?{plan:createPresentation(['ConfidentialMatter'],registeredHashes),registeredHashes}:undefined;
 const candidate=presentation?projectCourtPresentation(source,identity,presentation):projectCourtDocumentKeys(source,identity);
 await provisionProjection(directory,source,candidate,identity,presentation);
 expect(identify(packet)).toEqual(original);
 const dir=path.join(directory,'.court/case-keys');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,hash('private:original')+'.json'),JSON.stringify({version:1,key:'private:original',packetHash:original.packetHash}));
 expect((await adjudicate(packet,identity.entries[0].label)).method).toBe('precedent');
 const book=JSON.parse(candidate['.justice/book.json']);book[0].rule={type:'pathForbidden',scope:'new-operative-rule'};fs.writeFileSync(path.join(directory,'.justice/book.json'),JSON.stringify(book));
 expect(identify(packet).packetHash).not.toBe(original.packetHash);
 await expect(adjudicate(packet,identity.entries[0].label)).rejects.toThrow('different structured record');
});
