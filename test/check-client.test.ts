import {describe,it,expect,vi,beforeEach} from 'vitest';
const call=vi.hoisted(()=>vi.fn());
vi.mock('execa',()=>({execa:call}));
import {protectedCheckClient} from '../src/publication/checkClient.js';
const update={repository:'fixture/repo',refName:'refs/heads/canon',base:'a'.repeat(40),head:'b'.repeat(40),tree:'c'.repeat(40),policy:'d'.repeat(64),verifier:'e'.repeat(64)};
beforeEach(()=>call.mockReset());
describe('protected check worker client',()=>{
 it('uses the fixed worker with a minimal environment and update-bound evidence',async()=>{
  call.mockResolvedValue({exitCode:0,stdout:JSON.stringify({update,evidenceDigest:'f'.repeat(64)})});
  expect((await protectedCheckClient().tests(update)).update).toEqual(update);
  const [executable,args,options]=call.mock.calls[0];
  expect(executable).toBe('/usr/bin/sudo');expect(args).toEqual(['-n','/opt/vjs-publication/check-one','tests']);
  expect(options.extendEnv).toBe(false);expect(Object.keys(options.env).sort()).toEqual(['HOME','PATH']);
  expect(JSON.parse(options.input)).toEqual(update);
 });
 it('rejects failed, malformed and differently bound worker responses',async()=>{
  for(const result of [{exitCode:1,stdout:''},{exitCode:0,stdout:'{}'},{exitCode:0,stdout:JSON.stringify({update:{...update,head:'f'.repeat(40)},evidenceDigest:'f'.repeat(64)})}]){
   call.mockResolvedValue(result);await expect(protectedCheckClient().boundary(update)).rejects.toThrow();
  }
 });
});
