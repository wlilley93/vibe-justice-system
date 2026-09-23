import type {LLMProvider} from '../llm/provider.js';
import {BaselineIdentitySchema,type BaselineIdentity} from './qualification.js';
import {validateCliFallback} from '../llm/modelIdentity.js';
import {hash} from './types.js';

export function baselineIdentity(provider:LLMProvider,requestedModel:string,fallbackModel?:string):BaselineIdentity {
 const actual=provider.identity;
 if(!actual)throw new Error('Traditional baseline identity unavailable');
 if(fallbackModel){
  validateCliFallback(actual,requestedModel,fallbackModel);
  return BaselineIdentitySchema.parse({provider:actual.provider,requestedModel,observedModels:[requestedModel],fallbackModel});
 }
 const identity=BaselineIdentitySchema.parse({provider:actual.provider,requestedModel:actual.requestedModel,observedModels:actual.observedModels,...(actual.codex?{codex:actual.codex}:{})});
 if(identity.requestedModel!==requestedModel)throw new Error('Traditional provider ignored the configured model');
 return {...identity,observedModels:identity.observedModels.sort()};
}

/** Validate EVERY response, including JSON repair calls. A final successful
 * repair cannot conceal an earlier response from a different model. */
export function pinnedBaseline(provider:LLMProvider,expected:BaselineIdentity):LLMProvider {
 const frozen=BaselineIdentitySchema.parse(expected);
 frozen.observedModels.sort();
 const pin=hash(frozen);
 return {async complete(request){
  const output=await provider.complete(request);
  if(hash(baselineIdentity(provider,frozen.requestedModel,frozen.fallbackModel))!==pin)throw new Error('Traditional baseline model drift');
  return output;
 }};
}
