import { sign, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { UpdateSchema } from './permit.js';

const SettingsSchema=z.object({
  clientId:z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
  installationId:z.number().int().positive().safe(),
  repositoryId:z.number().int().positive().safe(),
  repository:UpdateSchema.shape.repository,
  workflows:z.boolean().default(false),
}).strict();
export type GitHubAppSettings=z.input<typeof SettingsSchema>;
const TokenSchema=z.object({
  token:z.string().min(1).max(16384).regex(/^[A-Za-z0-9_.-]+$/),
  expires_at:z.string().datetime(),
  permissions:z.record(z.string(),z.string()),
});
const RepositoriesSchema=z.object({total_count:z.literal(1),repositories:z.array(z.object({id:z.number(),full_name:z.string()})).length(1)});
const API='https://api.github.com';
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');

/** Construct only from protected publisher settings. Construction neither loads
 * a key nor obtains a token. Supply this callback to githubTransport so publish()
 * first admits and durably consumes the exact update's permit. Tokens stay in the
 * trusted Git subprocess environment, never URLs, argv, mirror config or logs. */
export function githubAppCredentials(input:GitHubAppSettings,readKey:()=>Promise<KeyObject>,
  fetcher:typeof fetch=fetch,now:()=>number=()=>Date.now()):()=>Promise<Record<string,string>> {
  const cfg=SettingsSchema.parse(input);
  if(cfg.repository.split('/').some(part=>part==='.'||part==='..'))throw new Error('Invalid repository');
  return async()=>{
    try{
      const key=await readKey();
      if(key.type!=='private'||key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength??0)<2048)throw new Error();
      const seconds=Math.floor(now()/1000);
      const unsigned=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:cfg.clientId,iat:seconds-60,exp:seconds+300});
      const jwt=unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),key).toString('base64url');
      const permissions:Record<string,string>={contents:'write',...(cfg.workflows?{workflows:'write'}:{})};
      const signal=AbortSignal.timeout(10000);
      const headers=(credential:string)=>({Accept:'application/vnd.github+json',Authorization:'Bearer '+credential,'X-GitHub-Api-Version':'2026-03-10','User-Agent':'VJS-protected-publisher'});
      const response=await fetcher(API+`/app/installations/${cfg.installationId}/access_tokens`,{
        method:'POST',redirect:'error',signal,headers:{...headers(jwt),'Content-Type':'application/json'},
        body:JSON.stringify({repository_ids:[cfg.repositoryId],permissions}),
      });
      if(response.status!==201)throw new Error();
      const token=TokenSchema.parse(await response.json());
      const expiry=Date.parse(token.expires_at),current=now();
      if(expiry<current+60000||expiry>current+3660000)throw new Error();
      const allowed={...permissions,metadata:'read'};
      if(Object.entries(permissions).some(([k,v])=>token.permissions[k]!==v)||
        Object.entries(token.permissions).some(([k,v])=>allowed[k as keyof typeof allowed]!==v))throw new Error();
      // Independently confirm the token can see exactly the protected repository,
      // including numeric identity, rather than trusting request narrowing alone.
      const scope=await fetcher(API+'/installation/repositories?per_page=2',{
        redirect:'error',signal,headers:headers(token.token),
      });
      if(scope.status!==200)throw new Error();
      const repositories=RepositoriesSchema.parse(await scope.json());
      const repository=repositories.repositories[0];
      if(repository.id!==cfg.repositoryId||repository.full_name.toLowerCase()!==cfg.repository.toLowerCase())throw new Error();
      if(Date.parse(token.expires_at)<now()+60000)throw new Error();
      const auth=Buffer.from('x-access-token:'+token.token).toString('base64');
      return {
        GIT_CONFIG_COUNT:'2',
        GIT_CONFIG_KEY_0:`http.https://github.com/${cfg.repository}.git.extraheader`,
        GIT_CONFIG_VALUE_0:'Authorization: Basic '+auth,
        GIT_CONFIG_KEY_1:'http.followRedirects',GIT_CONFIG_VALUE_1:'false',
      };
    }catch{throw new Error('GitHub App publication credentials unavailable');}
  };
}
