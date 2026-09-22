import {describe,it,expect,vi,beforeEach} from 'vitest';
const execute=vi.hoisted(()=>vi.fn());
vi.mock('execa',()=>({execa:execute}));
import {cliProvider} from '../src/llm/claudeCli.js';
const request={promptName:'fixture',caseId:'fixture',system:'Court rules',user:'Untrusted case submission'};
beforeEach(()=>{execute.mockReset();});
describe('completion-only CLI provider',()=>{
 it('selects the configured model and exposes the models actually reported',async()=>{
  execute.mockResolvedValue({stdout:JSON.stringify({result:'ready',modelUsage:{'fixture-model-1':{}}})});
  const provider=cliProvider('fixture-model-1');await provider.complete(request);
  const args=execute.mock.calls[0][1];expect(args[args.indexOf('--model')+1]).toBe('fixture-model-1');
  expect(provider.identity).toEqual({provider:'cli',requestedModel:'fixture-model-1',observedModels:['fixture-model-1']});
  execute.mockResolvedValue({stdout:JSON.stringify({result:'ready'})});await provider.complete(request);
  expect(provider.identity?.observedModels).toEqual([]);
 });
 it('separates instructions and submissions and disables agent capabilities',async()=>{
  execute.mockResolvedValue({stdout:JSON.stringify({result:'{"decision":"pending"}'})});
  expect(await cliProvider().complete(request)).toBe('{"decision":"pending"}');
  const args=execute.mock.calls[0][1];
  for(const flag of ['--safe-mode','--strict-mcp-config','--no-session-persistence'])expect(args).toContain(flag);
  expect(args[args.indexOf('--tools')+1]).toBe('');
  expect(args[args.indexOf('--mcp-config')+1]).toBe('{"mcpServers":{}}');
  expect(args[args.indexOf('--system-prompt')+1]).toBe(request.system);
  expect(args).not.toContain(request.user);expect(execute.mock.calls[0][2].input).toBe(request.user);
 });
 it.each(['command-error','provider-error','malformed'])('does not retry %s without restrictions',async mode=>{
  if(mode==='command-error')execute.mockRejectedValue(new Error('flag unavailable'));
  else execute.mockResolvedValue({stdout:mode==='malformed'?'raw response':JSON.stringify({is_error:true,result:'failure'})});
  await expect(cliProvider().complete(request)).rejects.toThrow();expect(execute).toHaveBeenCalledTimes(1);
 });
});

describe('explicit provider refusal fallback',()=>{
 const primary='claude-opus-5',fallback='claude-opus-4-8';
 const assistant=(model:string)=>({type:'assistant',message:{model}});
 const route={type:'system',subtype:'model_refusal_fallback',direction:'retry',scope:'session',trigger:'refusal',original_model:primary,fallback_model:fallback,api_refusal_category:'cyber'};
 const result=(models:string[])=>({type:'result',subtype:'success',is_error:false,result:'{"ruling":"yes"}',modelUsage:Object.fromEntries(models.map(m=>[m,{}]))});
 const stream=(events:unknown[])=>execute.mockResolvedValue({stdout:events.map(e=>JSON.stringify(e)).join('\n')});
 it('records the provider route and resets it on the next primary-only response',async()=>{
  stream([assistant(primary),route,assistant(fallback),result([primary,fallback])]);
  const p=cliProvider(primary,fallback);expect(await p.complete(request)).toBe('{"ruling":"yes"}');
  expect(p.identity).toEqual({provider:'cli',requestedModel:primary,observedModels:[fallback,primary],finalModel:fallback,refusalFallback:{from:primary,to:fallback,trigger:'refusal',category:'cyber'}});
  const args=execute.mock.calls[0][1];expect(args).toContain('--safe-mode');expect(args).toContain('--verbose');expect(args[args.indexOf('--output-format')+1]).toBe('stream-json');
  stream([assistant(primary),result([primary])]);await p.complete(request);
  expect(p.identity?.refusalFallback).toBeUndefined();expect(p.identity?.finalModel).toBe(primary);
 });
 it.each(['no-event','wrong-target','wrong-trigger','extra-model','wrong-final','duplicate-route','no-result','after-result','primary-after-fallback','fallback-before-event'])('rejects %s',async mode=>{
  let events:any[]=[assistant(primary),{...route},assistant(fallback),result([primary,fallback])];
  if(mode==='no-event')events.splice(1,1);
  if(mode==='wrong-target')events[1].fallback_model='claude-sonnet-4-8';
  if(mode==='wrong-trigger')events[1].trigger='overload';
  if(mode==='extra-model')events[3]=result([primary,fallback,'claude-haiku-4-5']);
  if(mode==='wrong-final')events[2]=assistant(primary);
  if(mode==='duplicate-route')events.splice(2,0,{...route});
  if(mode==='no-result')events.pop();
  if(mode==='after-result')events.push(assistant(primary));
  if(mode==='primary-after-fallback')events.splice(2,0,assistant(primary));
  if(mode==='fallback-before-event')events.unshift(assistant(fallback));
  stream(events);await expect(cliProvider(primary,fallback).complete(request)).rejects.toThrow();
  expect(execute).toHaveBeenCalledTimes(1);
 });
 it('accepts a refusal before primary output when the event and usage still attest that model',async()=>{
  stream([route,assistant(fallback),result([primary,fallback])]);
  await expect(cliProvider(primary,fallback).complete(request)).resolves.toBe('{"ruling":"yes"}');
 });
 it('retains a provider refusal whose category is null without inferring a category',async()=>{
  stream([assistant(primary),{...route,api_refusal_category:null},assistant(fallback),result([primary,fallback])]);
  const p=cliProvider(primary,fallback);await p.complete(request);
  expect(p.identity?.refusalFallback?.category).toBeNull();
 });
 it('rejects aliases and fallback identical to primary',()=>{
  expect(()=>cliProvider(primary,'opus')).toThrow();expect(()=>cliProvider(primary,primary)).toThrow();
 });
});
