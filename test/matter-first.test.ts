import {describe,it,expect,beforeEach,afterEach,vi} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {setRoot} from '../src/paths.js';
import {CasePacketSchema,DEFAULT_POLICY,type Answer,type Question} from '../src/adjudication/types.js';
import {adjudicate} from '../src/adjudication/coordinator.js';
import {loadConfig} from '../src/llm/provider.js';
let root:string;
beforeEach(()=>{
  root=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-matter-first-'));setRoot(root);
  fs.mkdirSync(path.join(root,'.justice'));fs.mkdirSync(path.join(root,'law'));
  fs.writeFileSync(path.join(root,'law/genesis.md'),'test jurisdiction');
  fs.writeFileSync(path.join(root,'.justice/book.json'),'[]');
  fs.writeFileSync(path.join(root,'.justice/SPEC-LAW.md'),'Decide only the question asked.');
  fs.writeFileSync(path.join(root,'vjs.config.json'),JSON.stringify({provider:'mock',citationCourtCode:'TST',maxJsonRepairs:0}));
});
afterEach(()=>{fs.rmSync(root,{recursive:true,force:true});vi.restoreAllMocks();});
const packet=()=>CasePacketSchema.parse({schemaVersion:1,question:'How must the court cite its own earlier recovery determinations?',actor:'clerk',evidence:[{id:'e1',kind:'statement',source:'fixture',content:'The submission asks about the court own record.'}]});
const jevConfig=()=>({...loadConfig(),jev:{model:'jev-1.13.0',mode:'auto' as const,policy:DEFAULT_POLICY}});
function client(intakeChoice:string){return {model:'jev-1.13.0',async ask(_s:unknown,questions:Record<string,Question>){
  const answers:Record<string,Answer>={};
  for(const [id,q] of Object.entries(questions)){
    const keys=Object.keys((q as any).criteria);
    const choice=id==='intake'?intakeChoice:(keys.includes('yes')?'yes':keys.includes('true')?'true':keys[0]);
    answers[id]={type:'choice',choice,confidence:1,probabilities:Object.fromEntries(keys.map(k=>[k,k===choice?1:0]))};
  }
  return {model:'jev-1.13.0',answers,inputTokens:1,ms:1};
}};}

it('refuses the known machinery class deterministically: no model call, no bench, no filing',async()=>{
  const ask=vi.fn(),traditional=vi.fn(),file=vi.fn();
  const result=await adjudicate(packet(),'publication-recovery:fixture',{config:jevConfig(),client:{model:'jev-1.13.0',ask} as never,traditional,file});
  expect(result.status).toBe('instrument_required');
  expect((result as any).method).toBe('mechanical');
  expect(ask).not.toHaveBeenCalled();expect(traditional).not.toHaveBeenCalled();expect(file).not.toHaveBeenCalled();
});

it('takes the intake class as the door for machinery questions the key screen has not seen',async()=>{
  const traditional=vi.fn(),file=vi.fn();
  const result=await adjudicate(packet(),'self-record:novel',{config:jevConfig(),client:client('machinery') as never,traditional,file});
  expect(result.status).toBe('instrument_required');
  expect((result as any).method).toBe('jev');
  expect(traditional).not.toHaveBeenCalled();expect(file).not.toHaveBeenCalled();
});

it('still takes matters to the bench and files them',async()=>{
  const traditional=vi.fn(async()=>({ruling:'Bench ruling.',reasoning:'The bench considered the record.',lawApplied:['SPEC-LAW']}));
  const file=vi.fn(async()=>({citation:'[2026] TST 1'}));
  const result=await adjudicate(packet(),'matter:1',{config:jevConfig(),client:client('completion') as never,traditional,file});
  expect(result.status).toBe('resolved');
  expect(traditional).toHaveBeenCalled();expect(file).toHaveBeenCalledTimes(1);
});
