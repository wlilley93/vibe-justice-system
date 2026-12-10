import {it,expect,vi,afterEach} from 'vitest';
import fs from 'node:fs';
import {generateKeyPairSync} from 'node:crypto';
import {protectedPath,PublisherSettingsSchema,publishConfigured} from '../src/publication/publisherService.js';
const mocks=vi.hoisted(()=>({publish:vi.fn(),transport:vi.fn(),credentials:vi.fn()}));
vi.mock('../src/publication/publish.js',()=>({publish:mocks.publish}));
vi.mock('../src/publication/gitTransport.js',()=>({githubTransport:mocks.transport}));
vi.mock('../src/publication/githubApp.js',()=>({githubAppCredentials:mocks.credentials}));
afterEach(()=>{vi.restoreAllMocks();vi.clearAllMocks();});
function stats(file:string,change:Record<string,unknown>={}){
 const isFile=file.endsWith('.json')||file.endsWith('.pem')||file.endsWith('/config')||file.endsWith('/HEAD');
 return {uid:0,mode:0o700,isSymbolicLink:()=>false,isFile:()=>isFile,isDirectory:()=>!isFile,...change} as fs.Stats;
}
it('requires protected ancestry, correct ownership, types and private secret modes',()=>{
 const stat=((p:string)=>stats(p)) as typeof fs.lstatSync;
 expect(()=>protectedPath('/etc/vjs/policy.json',0,'file',false,stat)).not.toThrow();
 for(const change of [{uid:999},{mode:0o722},{isSymbolicLink:()=>true},{isDirectory:()=>false}]){
  const bad=((p:string)=>stats(p,p==='/etc/vjs'?change:{})) as typeof fs.lstatSync;
  expect(()=>protectedPath('/etc/vjs/policy.json',0,'file',false,bad)).toThrow();
 }
 const readable=((p:string)=>stats(p,p.endsWith('.pem')?{mode:0o644}:{})) as typeof fs.lstatSync;
 expect(()=>protectedPath('/var/lib/vjs/key.pem',1234,'file',true,readable)).toThrow();
 expect(()=>protectedPath('/etc/vjs/../policy.json',0,'file',false,stat)).toThrow();
 expect(()=>protectedPath('policy.json',0,'file',false,stat)).toThrow();
});
function fixture(){
 const keys=['court','checks','issuer'].map(id=>({id,roles:[id],pem:generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}).toString()}));
 const policy={repository:'fixture/repo',protectedRefs:['refs/heads/main'],keys,policy:'a'.repeat(64),verifier:'b'.repeat(64),leanDirectory:'/opt/vjs/lean',stateDirectory:'/var/lib/vjs/state'};
 const settings={version:1,uid:1234,policy,mirror:'/var/lib/vjs/objects.git',keyFile:'/var/lib/vjs/key.pem',app:{clientId:'client',installationId:1,repositoryId:2}};
 const update={repository:policy.repository,refName:'refs/heads/main',base:'a'.repeat(40),head:'b'.repeat(40),tree:'c'.repeat(40),policy:policy.policy,verifier:policy.verifier};
 const receipt=(role:string)=>({keyId:role,signature:'a'.repeat(86),payload:{version:1,role,update,expiresAt:200,approved:true}});
 const envelope={keyId:'issuer',signature:'a'.repeat(86),payload:{version:1,id:'d'.repeat(64),update,issuedAt:100,expiresAt:200,authority:receipt('court'),checks:receipt('checks')}};
 return {settings,envelope};
}
it('rejects caller-selected destinations, key paths and additional settings',()=>{
 const {settings}=fixture();
 expect(()=>PublisherSettingsSchema.parse({...settings,remote:'https://attacker.test'})).toThrow();
 expect(()=>PublisherSettingsSchema.parse({...settings,keyFile:'relative.pem'})).toThrow();
 expect(()=>PublisherSettingsSchema.parse({...settings,uid:0})).toThrow();
});
it('constructs the fixed transport but loads no key when admission denies',async()=>{
 const {settings,envelope}=fixture();
 vi.spyOn(process,'getuid').mockReturnValue(1234);
 vi.spyOn(fs,'lstatSync').mockImplementation(((p:string)=>stats(p)) as typeof fs.lstatSync);
 const read=vi.spyOn(fs,'readFileSync');
 const lazy=vi.fn();mocks.credentials.mockReturnValue(lazy);mocks.transport.mockReturnValue({});
 mocks.publish.mockRejectedValue(new Error('Publication denied by kernel'));
 await expect(publishConfigured(settings,envelope)).rejects.toThrow('denied');
 expect(mocks.transport).toHaveBeenCalledWith(settings.mirror,settings.policy.repository,lazy);
 expect(mocks.credentials.mock.calls[0][0].repository).toBe(settings.policy.repository);
 expect(lazy).not.toHaveBeenCalled();expect(read).not.toHaveBeenCalled();
});
it('rejects a wrong process identity before broker or transport construction',async()=>{
 const {settings,envelope}=fixture();vi.spyOn(process,'getuid').mockReturnValue(999);
 await expect(publishConfigured(settings,envelope)).rejects.toThrow('identity');
 expect(mocks.transport).not.toHaveBeenCalled();expect(mocks.credentials).not.toHaveBeenCalled();
});
it('revalidates the private key path at credential acquisition time',async()=>{
 const {settings,envelope}=fixture();vi.spyOn(process,'getuid').mockReturnValue(1234);
 vi.spyOn(fs,'lstatSync').mockImplementation(((p:string)=>stats(p,p.endsWith('.pem')?{mode:0o644}:{})) as typeof fs.lstatSync);
 mocks.credentials.mockImplementation((_cfg,readKey)=>readKey);
 mocks.transport.mockImplementation((_mirror,_repository,credentials)=>({credentials}));
 mocks.publish.mockImplementation((_cfg,_input,transport)=>transport.credentials());
 await expect(publishConfigured(settings,envelope)).rejects.toThrow('Unprotected service path');
});
