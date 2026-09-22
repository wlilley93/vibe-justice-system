import {describe,it,expect} from 'vitest';
import {baselineIdentity,pinnedBaseline} from '../src/adjudication/baseline.js';
import {withLogging,type LLMProvider} from '../src/llm/provider.js';
import {completeJson} from '../src/llm/json.js';
import {z} from 'zod';
const request={promptName:'fixture',caseId:'fixture',system:'fixture',user:'fixture'};
function provider():LLMProvider {
 return {identity:{provider:'cli',requestedModel:'model-1',observedModels:['model-1']},async complete(){return '{"ok":true}';}};
}
describe('traditional benchmark model identity',()=>{
 it('freezes the expected identity rather than sharing a mutable caller object',async()=>{
  const p=provider(),expected=baselineIdentity(p,'model-1'),pinned=pinnedBaseline(p,expected);
  expected.observedModels.push('helper-2');p.identity!.observedModels=['model-1','helper-2'];
  await expect(pinned.complete(request)).rejects.toThrow('drift');
 });
 it('rejects unobserved, ignored and replaced model selections',()=>{
  expect(()=>baselineIdentity({async complete(){return ''; }},'model-1')).toThrow();
  const p=provider();expect(()=>baselineIdentity(p,'ignored-model')).toThrow();
  p.identity!.observedModels=[];expect(()=>baselineIdentity(p,'model-1')).toThrow();
  p.identity!.observedModels=['model-2'];expect(()=>baselineIdentity(p,'model-1')).toThrow();
 });
 it('preserves identity through logging without requiring interface changes for ordinary completions',()=>{
  const p=provider(),logged=withLogging(p,'mock');
  expect(baselineIdentity(logged,'model-1')).toEqual(baselineIdentity(p,'model-1'));
  p.identity!.observedModels=['changed'];expect(logged.identity?.observedModels).toEqual(['changed']);
 });
 it('rejects model drift on a JSON repair, before a repaired answer is accepted',async()=>{
  const p=provider();let calls=0;
  p.complete=async()=>{calls++;if(calls===1)return 'invalid';p.identity!.observedModels=['model-2'];return '{"ok":true}';};
  const pinned=pinnedBaseline(p,baselineIdentity(p,'model-1'));
  await expect(completeJson(pinned,z.object({ok:z.boolean()}),request,2)).rejects.toThrow();
  expect(calls).toBe(2);
 });
 it('rejects a changed auxiliary model even if the primary model remains',async()=>{
  const p=provider(),pinned=pinnedBaseline(p,baselineIdentity(p,'model-1'));
  p.identity!.observedModels=['model-1','helper-2'];
  await expect(pinned.complete(request)).rejects.toThrow('drift');
 });
});
