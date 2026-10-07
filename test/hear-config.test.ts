import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {courtRoleConfig,hearRun} from '../src/hear.js';
import {dispatchProvider,setDispatchOutDir,setDispatchCwd} from '../src/llm/dispatchProvider.js';
import {setRoot} from '../src/paths.js';
import {renderPrompt} from '../src/prompts.js';
import type {Config} from '../src/llm/provider.js';

const engine = process.cwd();
const config = JSON.parse(fs.readFileSync(path.join(engine,'vjs.config.json'),'utf8')) as Config;
let dir:string;
beforeEach(()=>{dir=fs.mkdtempSync(path.join(process.env.TMPDIR??os.tmpdir(),'vjs-hear-'));setRoot(engine);});
afterEach(()=>{setDispatchOutDir(null);setDispatchCwd(null);setRoot(engine);fs.rmSync(dir,{recursive:true,force:true});});

const roles=['claimant','defendant','claimant-rebuttal','defendant-rebuttal','judge-first-instance','judge-1','judge-2','judge-3',
  'judge-appeal.textualist','judge-appeal.purposivist','judge-appeal.pragmatist','judge-appeal.synthesis','judge-supreme','clerk','reviewer','researcher'];
describe('hearing court configuration',()=>{
  it.each(roles)('%s resolves the config model and effort at dispatch',async role=>{
    const script=path.join(dir,'dispatcher.cjs');
    fs.writeFileSync(script,`const fs=require('node:fs'); const args=process.argv.slice(2); const get=k=>args[args.indexOf(k)+1];
fs.writeFileSync(get('--out'),'completion');
fs.writeFileSync(get('--out')+'.manifest.json',JSON.stringify({verdict:'ok',dispatch_depth:1,resolved_model:get('--model'),effort:get('--effort')}));`);
    const cfg=courtRoleConfig({...config,model:'wrong-default',dispatch:{script,python:process.execPath,effort:'low'}},role);
    setDispatchOutDir(dir);setDispatchCwd(engine);
    const provider=dispatchProvider(cfg.model,cfg.dispatch);
    await provider.complete({promptName:role,caseId:'test',system:'test',user:'test'});
    const expectedModel=role==='researcher'?config.court!.researcherModel:config.court!.roleModel;
    const expectedEffort=role==='researcher'?config.court!.researcherEffort:config.court!.roleEffort;
    expect(provider.identity?.finalModel).toBe(expectedModel);
    const manifest=JSON.parse(fs.readFileSync(path.join(dir,'roles',role+'.out.md.manifest.json'),'utf8'));
    expect(manifest.effort).toBe(expectedEffort);
    expect(cfg.codex?.effort).toBe(expectedEffort);
  });
  it('rejects a missing court block rather than using a provider default',()=>{
    expect(()=>courtRoleConfig({...config,court:undefined})).toThrow();
  });
  it('fails closed when dispatch resolves another model',async()=>{
    const script=path.join(dir,'wrong.cjs');
    fs.writeFileSync(script,`const fs=require('node:fs'); const args=process.argv.slice(2); const out=args[args.indexOf('--out')+1];
fs.writeFileSync(out,'completion'); fs.writeFileSync(out+'.manifest.json',JSON.stringify({verdict:'ok',dispatch_depth:1,resolved_model:'wrong-model'}));`);
    setDispatchOutDir(dir);setDispatchCwd(engine);
    const cfg=courtRoleConfig(config);
    const provider=dispatchProvider(cfg.model,{script,python:process.execPath});
    await expect(provider.complete({promptName:'judge',caseId:'test',system:'test',user:'test'})).rejects.toThrow(/model mismatch/);
  });
  it.each(['quick','full','appeal','supreme'])('%s fails before opening a hearing when the kernel gate is off',async route=>{
    fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({...config,jellytot:{leanAndGate:false}}));setRoot(dir);
    await expect(hearRun(path.join(dir,'absent'),{route,reason:'test'})).rejects.toMatchObject({code:9});
    expect(fs.readdirSync(dir)).toEqual(['vjs.config.json']);
  });
  it('vjs hear run exits 9 with the kernel gate off',()=>{
    fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({...config,jellytot:{leanAndGate:false}}));
    const env={...process.env};delete env.VJS_CONFIG;delete env.VJS_JURISDICTION;
    const out=spawnSync(process.execPath,[path.join(engine,'dist/cli.js'),'--root',dir,'--json','hear','run','--run',path.join(dir,'absent'),'--route','quick','--reason','test'],{encoding:'utf8',env});
    expect(out.status).toBe(9);expect(out.stdout+out.stderr).toContain('kernel gate');
  });
});

describe('hearing prompt contract',()=>{
  it('no prompt file contains a model id',()=>{
    for(const file of fs.readdirSync(path.join(engine,'prompts')).filter(f=>f.endsWith('.md')))
      expect(fs.readFileSync(path.join(engine,'prompts',file),'utf8')).not.toMatch(/\b(?:gpt-\d[\w.-]*|claude-[\w.-]+|deepseek\/[\w.-]+|jev-\d[\w.-]*)\b/i);
  });
  it.each(['hear-claimant','hear-defendant'])('%s requests research and sourced facts',name=>{
    const {system}=renderPrompt(name,{});
    expect(system).toContain('## Research request');expect(system).toContain('up to 3');
    expect(system).toContain('no research requested');expect(system).toContain('evidence id and source');expect(system).toContain('SOURCE MISSING');
  });
  it('rebuttal carries both evidence packs and answers unsourced claims',()=>{
    const prompt=renderPrompt('hear-rebuttal',{ownEvidence:'E1 source A',opposingEvidence:'E2 source B'});
    expect(prompt.user).toContain('E1 source A');expect(prompt.user).toContain('E2 source B');expect(prompt.system).toContain('Answer unsourced claims');
  });
  it.each(['judge-first-instance','judge-hearing','judge-appeal'])('%s has no research authority and receives sourced evidence',name=>{
    const prompt=renderPrompt(name,{evidence:'E1 source A; E2 source B'});
    expect(prompt.system).toContain('You do not research and have no web access');expect(prompt.system).toContain('SOURCE MISSING is unsupported');
    expect(prompt.user).toContain('EVIDENCE (both sides, with sources)');expect(prompt.user).toContain('E1 source A; E2 source B');
  });
  it('researcher delegates rules to the Head of Research template',()=>{
    const prompt=renderPrompt('hear-researcher',{});
    expect(prompt.system).toContain('templates/court-researcher-brief.md');expect(prompt.system).toContain('if unavailable');
  });
});
