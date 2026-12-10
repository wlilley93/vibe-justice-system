import crypto from 'node:crypto';
import {z} from 'zod';
import {canonical, ConfigSchema, digestOf, policyDigest, REQUIRED_CHECKS, SignedReceiptSchema, UpdateSchema, type PublicationConfig, type Receipt, type SignedReceipt, type Update} from './permit.js';
import {installationDigest} from './installation.js';

const ObservationSchema=z.object({update:UpdateSchema,evidenceDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
type Observation=z.infer<typeof ObservationSchema>;
type Check=typeof REQUIRED_CHECKS[number];
export type CheckVerifiers=Record<Check,(update:Readonly<Update>)=>Promise<Observation>>;
export interface ReceiptSigner {keyId:string;privateKey:string}

function scope(config:PublicationConfig,input:Update){
  const cfg=ConfigSchema.parse(config),update=UpdateSchema.parse(input);
  if(policyDigest(cfg)!==cfg.policy||installationDigest(cfg.leanDirectory)!==cfg.verifier)throw new Error('Trusted receipt installation or policy drift');
  if(update.repository!==cfg.repository||!cfg.protectedRefs.includes(update.refName)||update.policy!==cfg.policy||update.verifier!==cfg.verifier)throw new Error('Receipt outside protected scope');
  return {cfg,update};
}
function sign(payload:Receipt,cfg:PublicationConfig,signer:ReceiptSigner):SignedReceipt {
  const trusted=cfg.keys.find(k=>k.id===signer.keyId&&k.roles.length===1&&k.roles[0]===payload.role);
  if(!trusted)throw new Error('Wrong receipt signing role');
  const privateKey=crypto.createPrivateKey(signer.privateKey),publicKey=crypto.createPublicKey(trusted.pem);
  if(privateKey.asymmetricKeyType!=='ed25519'||publicKey.asymmetricKeyType!=='ed25519'||!crypto.createPublicKey(privateKey).export({type:'spki',format:'der'}).equals(publicKey.export({type:'spki',format:'der'})))throw new Error('Untrusted receipt signing key');
  return SignedReceiptSchema.parse({keyId:signer.keyId,payload,signature:crypto.sign(null,Buffer.from(canonical(payload)),privateKey).toString('base64url')});
}

/** Protected service API, not a caller-facing JSON endpoint. Each verifier must
 * independently execute its fixed checks and reject on failure. Candidate jobs
 * cannot supply these functions or share a process/account with the signer.
 * There are deliberately no default/placeholder passing implementations. */
export async function produceCheckReceipt(config:PublicationConfig,input:Update,verifiers:CheckVerifiers,signer:ReceiptSigner):Promise<SignedReceipt>{
  const {cfg,update}=scope(config,input);
  // Check completeness before doing any work. Unknown providers cannot replace a requirement.
  if(Object.keys(verifiers).length!==REQUIRED_CHECKS.length||REQUIRED_CHECKS.some(k=>!Object.hasOwn(verifiers,k)||typeof verifiers[k]!=='function'))throw new Error('Every mandatory independent verifier is required');
  const observations:Record<string,Observation>={};
  for(const check of REQUIRED_CHECKS){
    const observed=ObservationSchema.parse(await verifiers[check](Object.freeze({...update})));
    if(canonical(observed.update)!==canonical(update))throw new Error('Check evidence belongs to another update');
    observations[check]=observed;
  }
  scope(cfg,update);
  return sign({version:1,role:'checks',approved:true,update,expiresAt:Math.floor(Date.now()/1000)+cfg.maxLifetime,checks:[...REQUIRED_CHECKS],recordDigest:digestOf(observations)},cfg,signer);
}

const FiledPublicationSchema=z.object({
  update:UpdateSchema,decision:z.literal('permit'),status:z.literal('standing'),
  citation:z.string().min(1),recordDigest:z.string().regex(/^[a-f0-9]{64}$/),
  proofDigest:z.string().regex(/^[a-f0-9]{64}$/),
  authorityDigest:z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type FiledPublication=z.infer<typeof FiledPublicationSchema>;
export interface PublicationCourt {
  /** The protected adapter must hold the jurisdiction lock, recover filings,
   * independently verify the book/judgment/citator and replay Lean, then call
   * consume before releasing the lock. A model answer or execution.verified flag
   * is insufficient. protectedCourtAdapter implements this for filed decisions. */
  withVerifiedFiling<T>(update:Readonly<Update>,consume:(filing:FiledPublication)=>T):Promise<T>;
}
export async function produceCourtReceipt(config:PublicationConfig,input:Update,court:PublicationCourt,signer:ReceiptSigner):Promise<SignedReceipt>{
  const {cfg,update}=scope(config,input);
  let receipt:SignedReceipt|undefined,active=true,calls=0;
  try{
    await court.withVerifiedFiling(Object.freeze({...update}),value=>{
      if(!active||++calls!==1)throw new Error('Invalid court verification session');
      const filing=FiledPublicationSchema.parse(value);
      if(canonical(filing.update)!==canonical(update))throw new Error('Ruling binds another update');
      if(!cfg.authority||filing.authorityDigest!==cfg.authority)throw new Error('Filing lacks the policy-pinned publication competence');
      scope(cfg,update);
      receipt=sign({version:1,role:'court',approved:true,update,citation:filing.citation,recordDigest:digestOf(filing),expiresAt:Math.floor(Date.now()/1000)+cfg.maxLifetime},cfg,signer);
    });
  }finally{active=false;}
  if(!receipt||calls!==1)throw new Error('No independently verified publication ruling');
  return receipt;
}
