import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {R,root} from '../paths.js';
import type {BookEntry} from '../kernel/book.js';
import {readBook,genesisDigest} from '../kernel/book.js';
import {digestOf,REQUIRED_CHECKS,UpdateSchema,type Update} from './permit.js';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
const citation=z.object({year:z.number().int().positive(),ordinal:z.number().int().positive()}).strict();
export const PublicationAuthoritySchema=z.object({
 version:z.literal(1),kind:z.literal('adopted-publication-competence'),
 citation,genesis:z.string().regex(/^sha256:[a-f0-9]{64}$/),instrumentDigest:digest,
 adoptionDigest:digest,organ:z.literal('genesis-sovereign'),
 repository:UpdateSchema.shape.repository,refs:z.array(UpdateSchema.shape.refName).nonempty(),
 resolves:z.literal('SPEC-LAW publication and public/private boundary deferral'),
 requirements:z.tuple([z.literal('typescript'),z.literal('tests'),z.literal('lean'),z.literal('proofs'),z.literal('governance'),z.literal('boundary'),z.literal('enforcement')]),
 autonomousCases:z.literal(true),mayWaiveChecks:z.literal(false),liftsContainment:z.literal(false),
}).strict();

function protectedJson(relative:string){
 const file=R(relative);
 if(fs.realpathSync(file)!==path.join(fs.realpathSync(root()),relative)||!fs.statSync(file).isFile())throw new Error('Unexpected authority record location');
 return JSON.parse(fs.readFileSync(file,'utf8'));
}

/** Called under the jurisdiction lock. The expected digest is installed policy,
 * never a packet field. This checks recorded competence, not the identity of a
 * human author: custody and initial adoption remain provisioning trust anchors.
 * Lean replay of the same ledger remains mandatory before any receipt is signed. */
export function verifyPublicationAuthority(update:Update,expectedDigest?:string){
 return verifyPublicationAuthorityRecords(update,expectedDigest,{grant:protectedJson('.justice/publication-authority.json'),
 adoption:protectedJson('.court/publication-adoption.json'),book:readBook(),genesis:genesisDigest()});
}

/** Same adopted-competence checks over protected data, without changing process
 * jurisdiction or importing candidate code. Pins and adoption custody are
 * supervisor trust anchors; this is not authentication of an adopting person. */
export function verifyPublicationAuthorityRecords(update:Pick<Update,'repository'|'refName'>,expectedDigest:string|undefined,
 records:{grant:unknown;adoption:unknown;book:BookEntry[];genesis:string}){
 if(!expectedDigest)throw new Error('Adopted publication authority is not pinned');
 const grant=PublicationAuthoritySchema.parse(records.grant);
 if(digestOf(grant)!==expectedDigest||grant.genesis!==records.genesis)throw new Error('Publication authority drift');
 const adoption=records.adoption;
 if(digestOf(adoption)!==grant.adoptionDigest)throw new Error('Publication adoption evidence drift');
 if(grant.repository!==update.repository||!grant.refs.includes(update.refName))throw new Error('Publication outside adopted competence');
 const book=records.book,same=(c:{year:number;ordinal:number})=>c.year===grant.citation.year&&c.ordinal===grant.citation.ordinal;
 const entries=book.filter(same),entry=entries[0];
 if(entries.length!==1||entry.kind!=='statute'||digestOf(entry)!==grant.instrumentDigest||book.some(e=>(e.supersedes ?? []).some(c=>same(c))))throw new Error('Publication grant absent, changed or superseded');
 const genesis=book.filter(e=>e.kind==='charter'&&e.ordinal===1&&e.authority.type==='sovereign');
 if(genesis.length!==1||entry.authority.type!=='derived'||entry.authority.parent.year!==genesis[0].year||entry.authority.parent.ordinal!==genesis[0].ordinal)throw new Error('Publication grant lacks genesis derivation');
 if(grant.requirements.join(',')!==REQUIRED_CHECKS.join(','))throw new Error('Publication requirements changed');
 return grant;
}
