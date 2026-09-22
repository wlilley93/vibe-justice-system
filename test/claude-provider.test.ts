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
