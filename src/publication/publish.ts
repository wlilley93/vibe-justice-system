import { ConfigSchema, EnvelopeSchema, UpdateSchema, policyDigest, type PublicationConfig } from './permit.js';
import { installationDigest } from './installation.js';
import { admit } from './kernel.js';
import { locked, readState, saveState } from './state.js';

/** Implementations belong to the protected installation, never candidate input.
 * inspect must obtain the remote base and resolve the candidate's commit/tree.
 * compareAndSwap must atomically require the exact observed base. */
export interface PublicationTransport {
  inspect(ref:string,head:string):Promise<{base:string;tree:string;fastForward:boolean}>;
  compareAndSwap(ref:string,base:string,head:string):Promise<void>;
}

/** Publisher-side admission for hosts such as GitHub without receive hooks.
 * No transport write or credential acquisition is permitted before this gate.
 * The transport and its destination must be constructed from protected settings. */
export async function publish(config:PublicationConfig, input:unknown, transport:PublicationTransport){
  const cfg=ConfigSchema.parse(config), envelope=EnvelopeSchema.parse(input);
  const request=envelope.payload.update;
  if(request.repository!==cfg.repository||!cfg.protectedRefs.includes(request.refName))throw new Error('Publication outside protected scope');
  if(policyDigest(cfg)!==cfg.policy||installationDigest(cfg.leanDirectory)!==cfg.verifier)throw new Error('Trusted installation or policy drift');
  return locked(cfg.stateDirectory,async()=>{
    const observed=await transport.inspect(request.refName,request.head);
    const update=UpdateSchema.parse({...request,base:observed.base,tree:observed.tree,policy:cfg.policy,verifier:cfg.verifier});
    const state=readState(cfg.stateDirectory),id=envelope.payload.id;
    const decision=await admit(update,envelope,cfg,{now:Math.floor(Date.now()/1000),fastForward:observed.fastForward,fresh:!state.used.includes(id)&&!state.revoked.includes(id)});
    if(!decision.allow)throw new Error('Publication denied by kernel');
    // Durably burn before requesting write credentials or performing a remote write.
    // Failure or uncertain network outcome requires reconciliation and a new permit.
    state.used.push(id);saveState(cfg.stateDirectory,state);
    await transport.compareAndSwap(update.refName,update.base,update.head);
    return {published:true as const,update,permitId:id};
  });
}
