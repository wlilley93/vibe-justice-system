import fs from 'node:fs';
import path from 'node:path';
import {IsolatedSettingsSchema,preparePreservationInput} from './isolatedChecks.js';
import {PreservationEvidenceSchema} from './governancePreservation.js';

/** Prepare everything before the administrator replaces a live configuration.
 * This does not certify preservation, grant a receipt or install privileges. */
export function stageCheckerSettings(revision:string,image:string,source:string,digest:string,stage:string){
 if(!/^[a-f0-9]{40}$/.test(revision))throw new Error('Invalid reviewed revision');
 const settings=IsolatedSettingsSchema.parse({image,release:'/opt/vjs-publication/releases/'+revision,
  mirror:'/var/lib/vjs-publication/objects.git',lean:'/opt/vjs-publication/toolchains/lean-4.33.1-linux',
  work:'/var/lib/vjs-publication/check-jobs',evidence:'/var/lib/vjs-publication/check-evidence',
  denylist:'/etc/vjs-publication/denylist',preservation:{file:source,digest},timeoutMs:180000});
 const preservation=preparePreservationInput(settings,stage);
 try{PreservationEvidenceSchema.parse(JSON.parse(fs.readFileSync(preservation,'utf8')));}
 catch{fs.rmSync(preservation);throw new Error('Invalid preservation bundle');}
 fs.chmodSync(preservation,0o600);
 settings.preservation!.file='/etc/vjs-publication/preservation/'+digest+'.json';
 const config=path.join(stage,'checker.json');
 fs.writeFileSync(config,JSON.stringify(settings)+'\n',{flag:'wx',mode:0o644});
 return {settings,preservation,config};
}
