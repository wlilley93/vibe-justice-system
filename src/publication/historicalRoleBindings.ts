import {z} from 'zod';
import {hash} from '../adjudication/types.js';
import {auditHistoricalAssentResolution} from './historicalAssent.js';
import {validateOriginalArchive} from './projectionArchive.js';
import {courtFromDocuments} from './projectionDocuments.js';

const Digest=z.string().regex(/^[a-f0-9]{64}$/);
const Source={sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),archiveDigest:Digest};
const Exhibit=z.object({...Source,id:z.string().min(1),path:z.string(),sha256:Digest}).passthrough();
const Group=z.object({...Source,citation:z.string(),rulingHash:Digest,packetHash:Digest,
 exhibits:z.array(Exhibit).min(1),basisFiles:z.array(z.object({path:z.string(),sha256:Digest}).strict()).optional(),
}).passthrough();
export const HistoricalRoleEvidenceSchema=z.object({version:z.literal(1),archive:z.unknown(),archiveDigest:Digest,
 inventory:z.array(z.object({path:z.string(),sha256:Digest}).strict()).min(1),
 courtDocuments:z.record(z.string()),dispositions:z.array(z.object({digest:Digest,document:z.unknown()}).strict()).min(1),
}).strict();

/** Binding audit only, run by trusted installed code with a supervisor-selected
 * bundle digest. Candidate-provided hashes do not establish trust. Recorded role
 * annotations are preserved, not interpreted or certified here. In particular a
 * filed verified flag is not a substitute for independent kernel proof replay. */
export function auditHistoricalRoleBindings(input:unknown,expectedDigest:string){
 Digest.parse(expectedDigest);
 if(hash(input)!==expectedDigest)throw new Error('Protected role evidence changed');
 const bundle=HistoricalRoleEvidenceSchema.parse(input);
 const archive=validateOriginalArchive(bundle.archive,bundle.inventory,bundle.archiveDigest);
 const assent=auditHistoricalAssentResolution(archive,bundle.inventory,bundle.archiveDigest);
 const unresolved=new Set(assent.records.filter(r=>!r.resolved).map(r=>r.path));
 const files=new Map(archive.files.map(f=>[f.path,f.sha256]));
 const court=courtFromDocuments(bundle.courtDocuments),citations=new Set<string>();
 for(const r of court.rulings){if(citations.has(r.citation))throw new Error('Duplicate court citation');citations.add(r.citation);}
 const seen=new Set<string>(),documents=new Set<string>();
 const bindings=[];
 for(const item of bundle.dispositions){
  if(hash(item.document)!==item.digest||documents.has(item.digest))throw new Error('Changed or duplicate disposition');
  documents.add(item.digest);
  const record=z.object({rulingVerified:z.literal(true),publicationAuthorized:z.literal(false),
   independentGovernanceVerified:z.literal(false),groups:z.array(z.unknown()).min(1).optional()}).passthrough().parse(item.document);
  for(const raw of record.groups??[record]){
   const group=Group.parse(raw);
   if(group.sourceCommit!==archive.sourceCommit||group.archiveDigest!==bundle.archiveDigest)throw new Error('Disposition source changed');
   const ruling=court.rulings.find(r=>r.citation===group.citation);
   if(!ruling||ruling.status!=='standing'||ruling.execution?.verified!==true||hash(ruling)!==group.rulingHash||ruling.execution.packetHash!==group.packetHash)
    throw new Error('Disposition ruling binding failed');
   for(const basis of group.basisFiles??[])if(files.get(basis.path)!==basis.sha256)throw new Error('Disposition basis changed');
   for(const exhibit of group.exhibits){
    if(exhibit.sourceCommit!==archive.sourceCommit||exhibit.archiveDigest!==bundle.archiveDigest||
     !unresolved.has(exhibit.path)||seen.has(exhibit.path)||files.get(exhibit.path)!==exhibit.sha256)
     throw new Error('Disposition exhibit coverage changed');
    seen.add(exhibit.path);
    bindings.push({path:exhibit.path,sha256:exhibit.sha256,citation:group.citation,rulingHash:group.rulingHash,
     packetHash:group.packetHash,dispositionDigest:item.digest,
     // Keep conditions and annotations verbatim; no exemption is inferred from them.
     recordedExhibit:exhibit,recordedGroup:raw});
   }
  }
 }
 if(seen.size!==unresolved.size)throw new Error('Unclassified historical records remain');
 return {kind:'historical-role-binding-audit' as const,evidenceDigest:expectedDigest,sourceCommit:archive.sourceCommit,
  archiveDigest:bundle.archiveDigest,covered:seen.size,bindings,roleMeritsAssessed:false as const,
  independentProofVerified:false as const,assentCertified:false as const,commencementCertified:false as const,
  independentGovernanceVerified:false as const,publicationAuthorized:false as const};
}
