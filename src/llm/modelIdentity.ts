import {z} from 'zod';

// An explicit version, never a moving family/latest alias. This release supports
// the CLI's single, provider-reported refusal fallback, not arbitrary routing.
export const FallbackModelSchema=z.string().regex(/^claude-(?:opus|sonnet|haiku)-\d+(?:-\d+){0,3}$/);
export const RefusalFallbackSchema=z.object({
  from:z.string().min(1),to:z.string().min(1),trigger:z.literal('refusal'),category:z.string().min(1).nullable(),
}).strict();
export interface ProviderIdentity {
  provider:'cli'|'api'|'codex'|'dispatch';requestedModel:string;observedModels:string[];
  codex?:{modelProvider:string;server:string;effort:'low'|'medium'|'high';instructionDigests:string[]};
  finalModel?:string;refusalFallback?:z.infer<typeof RefusalFallbackSchema>;
}

export function validateCliFallback(identity:ProviderIdentity,requested:string,fallback:string):void {
  FallbackModelSchema.parse(fallback);
  if(identity.provider!=='cli'||identity.requestedModel!==requested||fallback===requested)
    throw new Error('Traditional baseline model drift');
  const route=identity.refusalFallback===undefined?undefined:RefusalFallbackSchema.parse(identity.refusalFallback);
  const expected=route?[requested,fallback]:[requested];
  if(route&&(route.from!==requested||route.to!==fallback))throw new Error('Traditional baseline model drift');
  if(identity.finalModel!==(route?fallback:requested)||identity.observedModels.length!==expected.length||
    new Set(identity.observedModels).size!==expected.length||expected.some(m=>!identity.observedModels.includes(m)))
    throw new Error('Traditional baseline model drift');
}
