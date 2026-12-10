import {execa} from 'execa';
import {z} from 'zod';
import {REQUIRED_CHECKS,UpdateSchema,canonical} from './permit.js';
import type {CheckVerifiers} from './receipts.js';
const observation=z.object({update:UpdateSchema,evidenceDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();

/** Signing service calls a fixed, root-owned worker through sudo. The worker
 * receives no key, candidate-selected program, image, mount or runtime settings. */
export function protectedCheckClient():CheckVerifiers {
 return Object.fromEntries(REQUIRED_CHECKS.map(check=>[check,async(input:unknown)=>{
  const update=UpdateSchema.parse(input);
  const result=await execa('/usr/bin/sudo',['-n','/opt/vjs-publication/check-one',check],{
   input:canonical(update),env:{PATH:'/usr/bin:/bin',HOME:'/var/empty'},extendEnv:false,
   timeout:630000,maxBuffer:16384,reject:false,
  });
  if(result.exitCode!==0)throw new Error('Independent '+check+' verification unavailable');
  const observed=observation.parse(JSON.parse(result.stdout));
  if(canonical(observed.update)!==canonical(update))throw new Error('Independent evidence binding mismatch');
  return observed;
 }])) as CheckVerifiers;
}
