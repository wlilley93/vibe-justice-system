import crypto from 'node:crypto';
import {validateOpinionDisposition,type OpinionDisposition} from './opinionCustody.js';
import {validateOriginalArchive,type OriginalInventory} from './projectionArchive.js';

const PREFIX='archive/v2/lawpack/';
const ANCHORS=[
 'statutes/08-computer-first-realm.yaml',
 'statutes/09-consolidation-framework.yaml',
 'statutes/10-assented-record-protection.yaml',
 'provenance/founding/COMMENCEMENT-V2-0001.yaml',
 'provenance/founding/COMMENCEMENT-V2-0002.yaml',
].map(p=>PREFIX+p);

/** Preservation evidence only, never assent or a publication permit. Both pins
 * must originate in the protected source snapshot, not the candidate manifest.
 * Do not parse assent declarations as grants: unchanged historical records can
 * contain unresolved claims, which this check neither legitimises nor voids.
 * Candidate files must be the complete regular-file map of the exact Git tree.
 */
export function verifyHistoricalAuthorityPreservation(
 input:unknown,inventory:OriginalInventory,archiveDigest:string,
 candidate:ReadonlyMap<string,Uint8Array>,disposition?:OpinionDisposition,
){
 const archive=validateOriginalArchive(input,inventory,archiveDigest);
 const withheld=disposition?validateOpinionDisposition(disposition,archive,inventory,archiveDigest,candidate):new Set<string>();
 const originals=new Map(archive.files.filter(f=>f.path.startsWith(PREFIX)).map(f=>[f.path,f]));
 for(const anchor of ANCHORS)if(!originals.has(anchor))throw new Error('Historical authority source lacks required anchor');
 for(const [name,bytes] of candidate){
  if(!name.startsWith(PREFIX))continue;
  const original=originals.get(name);
  if(!original)throw new Error('Historical authority record added');
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  if(digest!==original.sha256)throw new Error('Historical authority record changed');
 }
 for(const name of originals.keys())if(!candidate.has(name)&&!withheld.has(name))throw new Error('Historical authority record omitted');
 return {kind:'historical-authority-preservation' as const,sourceCommit:archive.sourceCommit,
  archiveDigest,files:originals.size,withheld:withheld.size,assentCertified:false as const};
}
