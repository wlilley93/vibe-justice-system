import {z} from 'zod';
import {verifyPublicationAuthorityRecords} from './authority.js';
import {UpdateSchema} from './permit.js';
import {hash} from '../adjudication/types.js';
import {validateOriginalArchive} from './projectionArchive.js';
import {ProjectionPrivateSchema,ProjectionMarkerSchema} from './projectionRuntime.js';
import {courtFromDocuments} from './projectionDocuments.js';
import {validateProjectedCourt} from './projectionCourt.js';
import {MediaSelectionSchema,validateMediaDisposition} from './mediaCustody.js';
import {verifyHistoricalAuthorityPreservation} from './historicalAuthority.js';
import type {OpinionSelection} from './opinionCustody.js';
import {HistoricalRoleEvidenceSchema,auditHistoricalRoleBindings} from './historicalRoleBindings.js';
const Digest=z.string().regex(/^[a-f0-9]{64}$/);
const LegacyPreservationEvidenceSchema=z.object({version:z.literal(2),authority:z.object({digest:Digest,adoption:z.unknown(),repository:UpdateSchema.shape.repository,refName:UpdateSchema.shape.refName}).strict(),archive:z.unknown(),archiveDigest:Digest,
 projection:ProjectionPrivateSchema,mediaSelection:MediaSelectionSchema,sourceHtml:z.string(),
 opinionSelection:z.unknown()}).strict();
export const PreservationEvidenceSchema=z.discriminatedUnion('version',[
 LegacyPreservationEvidenceSchema,
 LegacyPreservationEvidenceSchema.extend({version:z.literal(3),historicalRoles:HistoricalRoleEvidenceSchema}),
]);
const decode=(b:Uint8Array)=>new TextDecoder('utf-8',{fatal:true}).decode(b);
/** Run only from the protected installation. The evidence digest is supplied by
 * the supervisor, never the candidate. No candidate imports, scripts or claims
 * select the checks. This proves preservation, not assent or publication power. */
export function verifyPublicationPreservation(input:unknown,expectedDigest:string,files:ReadonlyMap<string,Uint8Array>){
 Digest.parse(expectedDigest);
 if(hash(input)!==expectedDigest)throw new Error('Protected preservation evidence changed');
 const evidence=PreservationEvidenceSchema.parse(input);
 const archive=validateOriginalArchive(evidence.archive,evidence.projection.inventory,evidence.archiveDigest);
 const read=(name:string)=>{const b=files.get(name);if(!b)throw new Error('Required public preservation record missing');return decode(b);};
 const marker=ProjectionMarkerSchema.parse(JSON.parse(read('.justice/projection.json')));
 if(marker.archiveDigest!==evidence.archiveDigest||marker.privateArtifactDigest!==hash(evidence.projection))throw new Error('Public projection pins changed');
 if([...files.keys()].some(p=>p==='.court'||p.startsWith('.court/')))throw new Error('Private runtime records in public candidate');
 const courtPath=(p:string)=>p==='.justice/INDEX.md'||p==='.justice/book.json'||p==='law/genesis.md'||p.startsWith('.justice/judgments/');
 const original=Object.fromEntries(archive.files.filter(f=>courtPath(f.path)).map(f=>[f.path,decode(Buffer.from(f.base64,'base64'))]));
 const candidate=Object.fromEntries([...files].filter(([p])=>courtPath(p)).map(([p,b])=>[p,decode(b)]));
 const before=courtFromDocuments(original),after=courtFromDocuments(candidate);
 validateProjectedCourt(before,after,evidence.projection.identity,evidence.projection.presentation);
 const sourceGrant=archive.files.find(f=>f.path==='.justice/publication-authority.json');
 if(!sourceGrant)throw new Error('Original adopted grant missing');
 const publicGrant=read('.justice/publication-authority.json');
 if(publicGrant!==decode(Buffer.from(sourceGrant.base64,'base64')))throw new Error('Public adopted grant changed');
 const adopted=verifyPublicationAuthorityRecords(evidence.authority,evidence.authority.digest,{
 grant:JSON.parse(publicGrant),adoption:evidence.authority.adoption,book:after.book,genesis:after.genesisDigest});
 validateMediaDisposition(JSON.parse(read('archive/v1/custody-inventory.json')),evidence.mediaSelection,archive,evidence.projection.inventory,evidence.archiveDigest,evidence.sourceHtml,files);
 const historical=verifyHistoricalAuthorityPreservation(archive,evidence.projection.inventory,evidence.archiveDigest,files,{
  selection:evidence.opinionSelection as OpinionSelection,manifest:JSON.parse(read('archive/v2/custody/inventory.json'))});
 let historicalRoles;
 if(evidence.version===3){
  // The protected outer pin selects this evidence, never candidate data. Bind
  // its court and historical bytes to the SAME source used for preservation.
  if(hash(evidence.historicalRoles.courtDocuments)!==hash(original))throw new Error('Role evidence uses a different court snapshot');
  const roleArchive=validateOriginalArchive(evidence.historicalRoles.archive,evidence.historicalRoles.inventory,evidence.historicalRoles.archiveDigest);
  const sourceLawpack=new Map(archive.files.filter(f=>f.path.startsWith('archive/v2/lawpack/')).map(f=>[f.path,f.sha256]));
  if(roleArchive.files.length!==sourceLawpack.size)throw new Error('Role evidence uses a different historical inventory');
  for(const f of roleArchive.files){
   if(!f.path.startsWith('lawpack/v2/')||sourceLawpack.get('archive/v2/lawpack/'+f.path.slice('lawpack/v2/'.length))!==f.sha256)
    throw new Error('Role evidence uses different historical bytes');
  }
  const audit=auditHistoricalRoleBindings(evidence.historicalRoles,hash(evidence.historicalRoles));
  // Worker output contains references and counts, never private annotations.
  historicalRoles={evidenceDigest:audit.evidenceDigest,covered:audit.covered,roleMeritsAssessed:false as const,
   independentProofVerified:false as const,independentGovernanceVerified:false as const};
 }
 return {kind:'publication-preservation-evidence' as const,evidenceDigest:expectedDigest,sourceCommit:archive.sourceCommit,
 courtRecords:before.rulings.length,adoptedAuthorityDigest:evidence.authority.digest,authorityScope:{repository:adopted.repository,refName:evidence.authority.refName},historical,
 historicalRoles:historicalRoles??null,assentCertified:false as const,publicationAuthorized:false as const};
}
