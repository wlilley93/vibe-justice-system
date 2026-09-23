import {describe,it,expect} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import type {ChildProcessWithoutNullStreams} from 'node:child_process';
import {codexServerProvider,resolveCodexConfig,type Connect} from '../src/llm/codexServer.js';
import {root,setRoot} from '../src/paths.js';
import {baselineIdentity,pinnedBaseline} from '../src/adjudication/baseline.js';
import {getProvider,type Config} from '../src/llm/provider.js';

type Scenario='ok'|'legacy-phase'|'drift'|'unsafe'|'instructions'|'tool'|'request'|'timeout'|'disconnect'|'malformed'|'failed'|'rerouted'|'empty'|'rpc-error'|'unsupported-effort'|'missing-model'|'catalog-cycle';
function fixture(scenario:Scenario='ok',source='/secret/AGENTS.md'){
 const requests:any[]=[],children:any[]=[];
 const connect:Connect=(exe,args)=>{
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill(){this.emit('exit');return true;}});
  children.push(child);requests.push({exe,args});let buffer='';
  const emit=(m:any)=>child.stdout.write(JSON.stringify(m)+'\n');
  child.stdin.on('data',(chunk)=>{
   buffer+=chunk.toString();let n;
   while((n=buffer.indexOf('\n'))>=0){
    const r=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);requests.push(r);
    if(r.method==='initialize')emit({id:r.id,result:{userAgent:'codex/1.2.3'}});
    if(r.method==='model/list')emit({id:r.id,result:{data:['missing-model','catalog-cycle'].includes(scenario)?[]:[{model:'model-1',supportedReasoningEfforts:(scenario==='unsupported-effort'?['low','high']:['low','medium','high']).map(reasoningEffort=>({reasoningEffort}))}],nextCursor:scenario==='catalog-cycle'?'repeated':null}});
    if(r.method==='config/read')emit({id:r.id,result:{config:{mcp_servers:{private_tools:{enabled:true}}}}});
    if(r.method==='thread/start')emit({id:r.id,result:{thread:{id:'court'},model:scenario==='drift'?'other':'model-1',modelProvider:'local',approvalPolicy:'never',sandbox:{type:scenario==='unsafe'?'dangerFullAccess':'readOnly',networkAccess:false},instructionSources:scenario==='instructions'?[source]:[]}});
    if(r.method==='turn/start'){
     if(scenario==='rpc-error'){emit({id:r.id,error:{message:'PRIVATE'}});continue;}
     emit({id:r.id,result:{turn:{id:'turn'}}});
     queueMicrotask(()=>{
      const base={threadId:'court',turnId:'turn'};
      if(scenario==='timeout')return;
      if(scenario==='disconnect'){child.emit('exit');return;}
      if(scenario==='malformed'){child.stdout.write('{broken\n');return;}
      if(scenario==='request'){emit({id:500,method:'item/commandExecution/requestApproval',params:base});return;}
      if(scenario==='rerouted')emit({method:'model/rerouted',params:base});
      // Unrelated thread notifications cannot supply the court answer.
      emit({method:'item/completed',params:{threadId:'other',turnId:'turn',item:{type:'agentMessage',id:'foreign',phase:'final_answer',text:'wrong'}}});
      emit({method:'item/completed',params:{...base,item:{type:'agentMessage',id:'comment',phase:'commentary',text:'not final'}}});
      if(scenario==='tool')emit({method:'item/started',params:{...base,item:{type:'commandExecution',id:'cmd'}}});
      if(scenario!=='empty')emit({method:'item/completed',params:{...base,item:{type:'agentMessage',id:'final',phase:scenario==='legacy-phase'?null:'final_answer',text:'{"ok":true}'}}});
      emit({method:'turn/completed',params:{threadId:'court',turn:{id:'turn',status:scenario==='failed'?'failed':'completed',error:null}}});
     });
    }
   }
  });
  return child as unknown as ChildProcessWithoutNullStreams;
 };
 return {connect,requests,children};
}
const req={caseId:'case',promptName:'judge',system:'court contract',user:'case evidence'};
describe('Codex attach-only bench',()=>{
 it('uses isolated ephemeral threads and captures server identity',async()=>{
  const f=fixture(),p=codexServerProvider('model-1',{modelProvider:'local'},f.connect);
  expect(await p.complete(req)).toBe('{"ok":true}');
  expect(f.requests[0].args).toEqual(['app-server','proxy']);
  const start=f.requests.find(r=>r.method==='thread/start').params;
  expect(start).toMatchObject({model:'model-1',modelProvider:'local',ephemeral:true,environments:[],dynamicTools:[],allowProviderModelFallback:false,baseInstructions:'court contract'});
  expect(start.config['mcp_servers.private_tools.enabled']).toBe(false);
  expect(start.config['features.hooks']).toBe(false);
  expect(start.config['features.shell_tool']).toBe(false);
  expect(p.identity).toMatchObject({provider:'codex',observedModels:['model-1'],codex:{server:'codex/1.2.3',modelProvider:'local',effort:'medium'}});
  expect(Object.keys(p.timing!).sort()).toEqual(['cleanupMs','protocolSetupMs','totalMs','turnMs']);
  expect(Object.values(p.timing!).every(v=>Number.isFinite(v)&&v>=0)).toBe(true);
  expect(p.timing!.protocolSetupMs+p.timing!.turnMs+p.timing!.cleanupMs).toBeCloseTo(p.timing!.totalMs,6);
  const baseline=baselineIdentity(p,'model-1');
  await expect(pinnedBaseline(p,baseline).complete(req)).resolves.toBe('{"ok":true}');
  expect(f.children).toHaveLength(2);
  expect(f.requests.filter(r=>r.method==='thread/start')[1].params.cwd).not.toBe(start.cwd);
 });
 for(const scenario of ['drift','unsafe','instructions','tool','request','timeout','disconnect','malformed','failed','rerouted','empty','rpc-error','unsupported-effort','missing-model','catalog-cycle'] as Scenario[])
  it(`fails closed on ${scenario}`,async()=>{
   const f=fixture(scenario),p=codexServerProvider('model-1',{modelProvider:'local',timeoutMs:100},f.connect);
   await expect(p.complete(req)).rejects.toThrow();
   expect(p.identity?.observedModels).toEqual([]);
   expect(p.timing).toBeUndefined();
   if(['drift','unsafe','instructions'].includes(scenario))expect(f.requests.some(r=>r.method==='turn/start')).toBe(false);
   if(['unsupported-effort','missing-model','catalog-cycle'].includes(scenario))expect(f.requests.some(r=>r.method==='thread/start')).toBe(false);
  });
 it('accepts a single completed unphased final from older servers',async()=>{
  const p=codexServerProvider('model-1',{modelProvider:'local'},fixture('legacy-phase').connect);
  await expect(p.complete(req)).resolves.toBe('{"ok":true}');
 });
 it('rejects server/route changes during pinned qualification',async()=>{
  const p=codexServerProvider('model-1',{modelProvider:'local'},fixture().connect);
  await p.complete(req);
  const frozen=baselineIdentity(p,'model-1');frozen.codex!.server='different';
  await expect(pinnedBaseline(p,frozen).complete(req)).rejects.toThrow('drift');
 });
 it('accepts only explicitly pinned trusted instruction content and binds it to qualification',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'vjs-pin-test-')),file=path.join(dir,'AGENTS.md');
  try{
   writeFileSync(file,'Trusted machine context');
   const sha256=createHash('sha256').update('Trusted machine context').digest('hex');
   const p=codexServerProvider('model-1',{modelProvider:'local',instructionPins:[{path:file,sha256}]},fixture('instructions',file).connect);
   await expect(p.complete(req)).resolves.toBe('{"ok":true}');
   expect(p.timing).toBeDefined();
   expect(baselineIdentity(p,'model-1').codex?.instructionDigests).toEqual([sha256]);
   writeFileSync(file,'Changed context');
   await expect(p.complete(req)).rejects.toThrow('instruction changed');
   expect(p.identity?.observedModels).toEqual([]);
   expect(p.timing).toBeUndefined();
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('loads private instruction pins and rejects missing or ambiguous pin configuration',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'vjs-pin-config-')),file=path.join(dir,'pins.json');
  try{
   const pin={path:path.join(dir,'AGENTS.md'),sha256:'a'.repeat(64)};
   writeFileSync(file,JSON.stringify([pin]));
   expect(resolveCodexConfig({modelProvider:'local',instructionPinsFile:file}).instructionPins).toEqual([pin]);
   expect(()=>resolveCodexConfig({modelProvider:'local',instructionPinsFile:file,instructionPins:[pin]})).toThrow('Choose');
   rmSync(file);
   expect(()=>resolveCodexConfig({modelProvider:'local',instructionPinsFile:file})).toThrow('unavailable');
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('does not require private pins until a model completion is actually requested',async()=>{
  const p=await getProvider({provider:'codex',model:'model-1',codex:{modelProvider:'local',instructionPinsFile:'/missing-vjs-private-pins.json'}} as Config);
  await expect(p.complete(req)).rejects.toThrow('pins unavailable');
 });
 it('anchors relative private pins before benchmark jurisdictions change',async()=>{
  const original=root(),dir=mkdtempSync(path.join(tmpdir(),'vjs-pin-root-')),file=path.join(dir,'AGENTS.md');
  try{
   writeFileSync(file,'Trusted machine context');
   const sha256=createHash('sha256').update('Trusted machine context').digest('hex');
   writeFileSync(path.join(dir,'pins.json'),JSON.stringify([{path:file,sha256}]));setRoot(dir);
   const p=codexServerProvider('model-1',{modelProvider:'local',instructionPinsFile:'pins.json'},fixture('instructions',file).connect);
   setRoot(path.join(dir,'different-jurisdiction'));
   await expect(p.complete(req)).resolves.toBe('{"ok":true}');
  }finally{setRoot(original);rmSync(dir,{recursive:true,force:true});}
 });
 it('never falls back to Claude on invalid Codex config',async()=>{
  await expect(getProvider({provider:'codex',model:'model-1',codex:{modelProvider:'local'},traditionalFallbackModel:'claude-opus-5'} as Config)).rejects.toThrow('fallback');
  await expect(getProvider({provider:'codex',model:'model-1'} as Config)).rejects.toThrow();
 });
});
