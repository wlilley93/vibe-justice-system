import { execa } from 'execa';
import { UpdateSchema } from './permit.js';
import type { PublicationTransport } from './publish.js';

/** Protected mirror only: no checkout, candidate config, hooks or candidate code.
 * A deployment must supply a protected credential broker; it is invoked only for
 * the admitted write. Credentials must never be installed in the mirror config.
 * remote is administrator-selected; tests use a disposable local bare repository. */
export function gitTransport(directory:string,remote:string,writeEnvironment?:()=>Promise<Record<string,string>>):PublicationTransport {
  const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')));
  const git=async(args:string[],extra:Record<string,string>={})=>{
    try{return await execa('git',['-c','core.hooksPath=/dev/null','-c','credential.helper=','-c','push.followTags=false',...args],{
      cwd:directory,env:{...clean,...extra,GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1'},extendEnv:false,timeout:30000,reject:false,
    });}catch{throw new Error('Publication transport unavailable');}
  };
  return {
    async inspect(ref,head){
      UpdateSchema.shape.refName.parse(ref);UpdateSchema.shape.head.parse(head);
      const current=await git(['ls-remote','--refs',remote,ref]);
      const rows=current.stdout.trim().split('\n').filter(Boolean);
      if(current.exitCode!==0||rows.length!==1)throw new Error('Remote branch unavailable or ambiguous');
      const [base,name]=rows[0].split('\t');
      if(name!==ref)throw new Error('Unexpected remote branch');
      UpdateSchema.shape.base.parse(base);
      // Objects must already have been imported into this protected bare mirror.
      const commit=await git(['rev-parse','--verify',head+'^{commit}']);
      const tree=await git(['rev-parse','--verify',head+'^{tree}']);
      if(commit.exitCode!==0||commit.stdout.trim()!==head||tree.exitCode!==0)throw new Error('Candidate commit unavailable');
      const forward=await git(['merge-base','--is-ancestor',base,head]);
      return {base,tree:UpdateSchema.shape.tree.parse(tree.stdout.trim()),fastForward:forward.exitCode===0};
    },
    async compareAndSwap(ref,base,head){
      UpdateSchema.shape.refName.parse(ref);UpdateSchema.shape.base.parse(base);UpdateSchema.shape.head.parse(head);
      let credentialEnv:Record<string,string>;
      try{credentialEnv=writeEnvironment?await writeEnvironment():{};}
      catch{throw new Error('Publication credential broker unavailable; permit consumed');}
      const result=await git(['push','--porcelain','--no-follow-tags','--recurse-submodules=no',`--force-with-lease=${ref}:${base}`,remote,`${head}:${ref}`],credentialEnv);
      if(result.exitCode!==0)throw new Error('Remote publication failed or changed; permit consumed');
    },
  };
}

export function githubTransport(directory:string,repository:string,writeEnvironment:()=>Promise<Record<string,string>>){
  UpdateSchema.shape.repository.parse(repository);
  if(repository.split('/').some(part=>part==='.'||part==='..'))throw new Error('Invalid repository');
  return gitTransport(directory,`https://github.com/${repository}.git`,writeEnvironment);
}
