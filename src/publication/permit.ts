import crypto from 'node:crypto';
import { z } from 'zod';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const oid = z.string().regex(/^[a-f0-9]{40}$/).refine(v => !/^0+$/.test(v));
export const UpdateSchema = z.object({
  repository: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  refName: z.string().regex(/^refs\/heads\/[A-Za-z0-9_/-]+$/),
  base: oid, head: oid, tree: oid, policy: digest, verifier: digest,
}).strict();
export type Update = z.infer<typeof UpdateSchema>;
export const REQUIRED_CHECKS = ['typescript', 'tests', 'lean', 'proofs', 'governance', 'boundary', 'enforcement'] as const;
const ReceiptSchema = z.object({
  version: z.literal(1), role: z.enum(['court', 'checks']), update: UpdateSchema,
  expiresAt: z.number().int().positive(), approved: z.literal(true),
  // A court receipt attests an already verified filing, not a model's raw approval.
  citation: z.string().min(1).optional(), recordDigest: digest.optional(),
  checks: z.array(z.enum(REQUIRED_CHECKS)).optional(),
}).strict();
export type Receipt = z.infer<typeof ReceiptSchema>;
const signed = <T extends z.ZodTypeAny>(payload: T) => z.object({
  keyId: z.string().regex(/^[a-z0-9_-]{1,80}$/), payload,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
}).strict();
export const SignedReceiptSchema = signed(ReceiptSchema);
export const PermitSchema = z.object({
  version: z.literal(1), id: digest, update: UpdateSchema,
  issuedAt: z.number().int().nonnegative(), expiresAt: z.number().int().positive(),
  authority: SignedReceiptSchema, checks: SignedReceiptSchema,
}).strict();
export const EnvelopeSchema = signed(PermitSchema);
export type Envelope = z.infer<typeof EnvelopeSchema>;
export type SignedReceipt = z.infer<typeof SignedReceiptSchema>;
export const ConfigSchema = z.object({
  repository: UpdateSchema.shape.repository,
  protectedRefs: z.array(UpdateSchema.shape.refName).nonempty(),
  policy: digest, verifier: digest,
  authority: digest.optional(),
  maxLifetime: z.number().int().min(1).max(3600).default(900),
  keys: z.array(z.object({id: z.string(), pem: z.string(), roles: z.array(z.enum(['issuer','court','checks'])).nonempty()}).strict()).nonempty(),
  leanDirectory: z.string().startsWith('/'), stateDirectory: z.string().startsWith('/'),
}).strict().superRefine((c,ctx) => {
  if(c.keys.some(k=>k.roles.length!==1)||new Set(c.keys.map(k=>crypto.createPublicKey(k.pem).export({type:'spki',format:'der'}).toString('base64'))).size!==c.keys.length)ctx.addIssue({code:'custom',message:'Issuer, court and checker identities must use distinct keys and roles'});
  if(new Set(c.keys.map(k=>k.id)).size!==c.keys.length)ctx.addIssue({code:'custom',message:'Duplicate trust key'});
});
export type PublicationConfig = z.infer<typeof ConfigSchema>;
export function canonical(value: unknown): string {
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
  return JSON.stringify(value);
}
export const digestOf = (value:unknown) => crypto.createHash('sha256').update(canonical(value)).digest('hex');
export function policyDigest(cfg:PublicationConfig):string {
  return digestOf({version:1,repository:cfg.repository,protectedRefs:[...cfg.protectedRefs].sort(),authority:cfg.authority,maxLifetime:cfg.maxLifetime,keys:[...cfg.keys].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(k=>({...k,roles:[...k.roles].sort()})),requiredChecks:REQUIRED_CHECKS});
}
function validSignature(value:{keyId:string;payload:unknown;signature:string}, role:'issuer'|'court'|'checks', cfg:PublicationConfig):boolean {
  try {
    const trusted=cfg.keys.find(k=>k.id===value.keyId&&k.roles.includes(role));
    if(!trusted)return false;
    const key=crypto.createPublicKey(trusted.pem);
    return key.asymmetricKeyType==='ed25519'&&crypto.verify(null,Buffer.from(canonical(value.payload)),key,Buffer.from(value.signature,'base64url'));
  }catch{return false;}
}
export function evidence(envelope:Envelope,cfg:PublicationConfig){
  const p=envelope.payload;
  const validReceipt=(receipt:SignedReceipt,role:'court'|'checks')=>
    receipt.payload.role===role&&validSignature(receipt,role,cfg)&&
    canonical(receipt.payload.update)===canonical(p.update)&&receipt.payload.expiresAt>=p.expiresAt;
  return {
    signatureValid: validSignature(envelope,'issuer',cfg),
    authorityVerified: validReceipt(p.authority,'court')&&!!p.authority.payload.citation&&!!p.authority.payload.recordDigest,
    checksVerified: validReceipt(p.checks,'checks')&&REQUIRED_CHECKS.every(c=>p.checks.payload.checks?.includes(c)),
  };
}

/** Privileged issuer only. Court and isolated-checker receipts are independently
 * authenticated; a caller's JSON assertion or green status name cannot issue a permit. */
export function issuePermit(update:Update, authority:SignedReceipt, checks:SignedReceipt,
  cfg:PublicationConfig,keyId:string,privateKey:string,now:number,lifetime=cfg.maxLifetime):Envelope {
  if(policyDigest(cfg)!==cfg.policy)throw new Error('Trusted policy content has changed');
  if(update.repository!==cfg.repository||!cfg.protectedRefs.includes(update.refName)||update.policy!==cfg.policy||update.verifier!==cfg.verifier)throw new Error('Issuance outside trusted policy');
  if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(lifetime)||lifetime<1||lifetime>cfg.maxLifetime)throw new Error('Invalid permit lifetime');
  const payload=PermitSchema.parse({version:1,id:crypto.randomBytes(32).toString('hex'),update,issuedAt:now,expiresAt:now+lifetime,authority,checks});
  const envelope=EnvelopeSchema.parse({keyId,payload,signature:crypto.sign(null,Buffer.from(canonical(payload)),privateKey).toString('base64url')});
  const e=evidence(envelope,cfg);
  if(!e.signatureValid||!e.authorityVerified||!e.checksVerified)throw new Error('Trusted verified-court and complete-check receipts required');
  return envelope;
}
