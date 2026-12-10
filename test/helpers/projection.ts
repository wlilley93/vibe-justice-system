import type {PresentationContext} from '../../src/publication/projectionPresentation.js';
import fs from 'node:fs';import path from 'node:path';
import {withLock} from '../../src/lock.js';import {createOriginalArchive,persistOriginalArchive} from '../../src/publication/projectionArchive.js';
import {hash} from '../../src/adjudication/types.js';import type {ProjectionIdentity} from '../../src/publication/projectionIdentity.js';
export function projectionDocumentsFixture(){
 const input={question:'Question',facts:'Facts\n## Ruling\nparty-injected heading',ruling:'Actual holding',reasoning:'Court reasons',lawApplied:['genesis'],execution:{verified:true}};
 const judgment=(ordinal:number,status:string)=>'---\ncitation: "[2026] TST '+ordinal+'"\ncourt: first-instance\nquestionKey: "private:original"\ncaseId: matter\ndate: 2026-09-23\nstatus: '+status+'\npayload: '+Buffer.from(JSON.stringify(input)).toString('base64')+'\n---\n## Question\n'+input.question+'\n\n## Facts\n'+input.facts+'\n\n## Ruling\n'+input.ruling+'\n\n## Reasoning\n'+input.reasoning+'\n\n## Law applied\n- genesis\n';
 return {'.justice/INDEX.md':'# Citator\n\n| Citation | Court | Question key | File |\n|---|---|---|---|\n| [2026] TST 1 | first-instance | private:original | judgments/first-instance/1.md |\n| [2026] TST 2 | first-instance | private:original | judgments/first-instance/2.md |\n',
 '.justice/judgments/first-instance/1.md':judgment(1,'overturned:[2026] TST 2'),'.justice/judgments/first-instance/2.md':judgment(2,'standing'),'.justice/book.json':'[]','law/genesis.md':'Original genesis'};
}

export async function provisionProjection(directory:string,source:Record<string,string>,candidate:Record<string,string>,identity:ProjectionIdentity,presentation?:PresentationContext){
 const captured=createOriginalArchive(Object.entries(source).map(([path,text])=>({path,bytes:Buffer.from(text)})),{actor:'fixture',custodian:'fixture',sourceCommit:'a'.repeat(40),createdAt:'2026-09-23T00:00:00.000Z'});
 const archiveDir=path.join(directory,'.court','original-archives');fs.mkdirSync(archiveDir,{mode:0o700,recursive:true});
 await withLock('fixture custody',async()=>{persistOriginalArchive(archiveDir,captured.archive,captured.inventory,captured.digest);});
 const artifact={version:1,identity,inventory:captured.inventory,...(presentation?{presentation}:{})},privateArtifactDigest=hash(artifact),privateDir=path.join(directory,'.court','projection');
 fs.mkdirSync(privateDir,{mode:0o700,recursive:true});const privateFile=path.join(privateDir,privateArtifactDigest+'.json');fs.writeFileSync(privateFile,JSON.stringify(artifact),{mode:0o600});
 for(const [name,text]of Object.entries(candidate)){const target=path.join(directory,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);}
 const marker={version:1,archiveDigest:captured.digest,privateArtifactDigest};fs.writeFileSync(path.join(directory,'.justice','projection.json'),JSON.stringify(marker));
 return {marker,privateFile,artifact,archiveFile:path.join(archiveDir,captured.digest+'.json')};
}
