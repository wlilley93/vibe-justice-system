import {describe,it,expect,vi} from 'vitest';
import {generateKeyPairSync,verify} from 'node:crypto';
import {githubAppCredentials} from '../src/publication/githubApp.js';

const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const settings={clientId:'Iv1.fixture',installationId:7,repositoryId:42,repository:'fixture/court'};
const now=Date.parse('2026-09-22T00:00:00.000Z');
const token=()=>({token:'ghs_fixture_variable_length.token',expires_at:new Date(now+3600000).toISOString(),permissions:{contents:'write',metadata:'read'}});
const scope=()=>({total_count:1,repositories:[{id:42,full_name:'fixture/court'}]});
function network(value:unknown=token(),repositories:unknown=scope()){
 return vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify(value),{status:201})).mockResolvedValueOnce(new Response(JSON.stringify(repositories),{status:200}));
}
describe('protected GitHub App credential broker',()=>{
 it('is lazy, signs the pinned app JWT, and requests only the protected repository and permissions',async()=>{
  const read=vi.fn(async()=>privateKey),fetcher=network();
  const broker=githubAppCredentials(settings,read,fetcher,()=>now);
  expect(read).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
  const env=await broker();
  expect(read).toHaveBeenCalledTimes(1);
  const [url,request]=fetcher.mock.calls[0];
  expect(url).toBe('https://api.github.com/app/installations/7/access_tokens');
  expect(request?.redirect).toBe('error');expect(request?.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(request!.body as string)).toEqual({repository_ids:[42],permissions:{contents:'write'}});
  const jwt=(request!.headers as Record<string,string>).Authorization.slice(7),[header,payload,signature]=jwt.split('.');
  expect(JSON.parse(Buffer.from(header,'base64url').toString())).toEqual({alg:'RS256',typ:'JWT'});
  expect(JSON.parse(Buffer.from(payload,'base64url').toString())).toEqual({iss:settings.clientId,iat:now/1000-60,exp:now/1000+300});
  expect(verify('RSA-SHA256',Buffer.from(header+'.'+payload),publicKey,Buffer.from(signature,'base64url'))).toBe(true);
  expect(fetcher.mock.calls[1][0]).toBe('https://api.github.com/installation/repositories?per_page=2');
  expect(env.GIT_CONFIG_KEY_0).toBe('http.https://github.com/fixture/court.git.extraheader');
  expect(Buffer.from(env.GIT_CONFIG_VALUE_0.slice('Authorization: Basic '.length),'base64').toString()).toBe('x-access-token:'+token().token);
  expect(env.GIT_CONFIG_KEY_1).toBe('http.followRedirects');expect(env.GIT_CONFIG_VALUE_1).toBe('false');
 });
 it('requires an explicit protected setting for workflow writes',async()=>{
  const value={...token(),permissions:{...token().permissions,workflows:'write'}},fetcher=network(value);
  await githubAppCredentials({...settings,workflows:true},async()=>privateKey,fetcher,()=>now)();
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string).permissions).toEqual({contents:'write',workflows:'write'});
  await expect(githubAppCredentials(settings,async()=>privateKey,network(value),()=>now)()).rejects.toThrow('credentials unavailable');
 });
 it.each([
  {...token(),permissions:{contents:'read'}},
  {...token(),permissions:{contents:'write',administration:'write'}},
  {...token(),expires_at:new Date(now+1000).toISOString()},
  {...token(),expires_at:new Date(now+7200000).toISOString()},
  {...token(),token:'secret\nheader-injection'},
 ])('rejects excess authority, expiry and malformed tokens without returning credentials',async value=>{
  await expect(githubAppCredentials(settings,async()=>privateKey,network(value),()=>now)()).rejects.toThrow('GitHub App publication credentials unavailable');
 });
 it.each([
  {total_count:2,repositories:[{id:42,full_name:'fixture/court'},{id:43,full_name:'fixture/other'}]},
  {total_count:1,repositories:[{id:43,full_name:'fixture/court'}]},
  {total_count:1,repositories:[{id:42,full_name:'fixture/other'}]},
  {total_count:1,repositories:[]},
 ])('rejects wider or changed repository scope',async repositories=>{
  await expect(githubAppCredentials(settings,async()=>privateKey,network(token(),repositories),()=>now)()).rejects.toThrow('credentials unavailable');
 });
 it('redacts provider bodies, network errors and private-key failures',async()=>{
  for(const fetcher of [vi.fn<typeof fetch>().mockResolvedValue(new Response('private-provider-body',{status:403})),vi.fn<typeof fetch>().mockRejectedValue(new Error('private-network-error'))]){
   await expect(githubAppCredentials(settings,async()=>privateKey,fetcher,()=>now)()).rejects.toThrow(/^GitHub App publication credentials unavailable$/);
  }
  const fetcher=network();
  await expect(githubAppCredentials(settings,async()=>{throw new Error('private-key-content');},fetcher,()=>now)()).rejects.toThrow(/^GitHub App publication credentials unavailable$/);
  expect(fetcher).not.toHaveBeenCalled();
 });
 it('rejects non-RSA keys and invalid protected settings before contacting GitHub',async()=>{
  const other=generateKeyPairSync('ed25519').privateKey,fetcher=network();
  await expect(githubAppCredentials(settings,async()=>other,fetcher,()=>now)()).rejects.toThrow('credentials unavailable');
  expect(fetcher).not.toHaveBeenCalled();
  expect(()=>githubAppCredentials({...settings,installationId:-1},async()=>privateKey)).toThrow();
  expect(()=>githubAppCredentials({...settings,repository:'../court'},async()=>privateKey)).toThrow();
 });
});
