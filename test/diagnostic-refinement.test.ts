import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {root,setRoot} from '../src/paths.js';
import {DEFAULT_POLICY,hash} from '../src/adjudication/types.js';
import {seed} from '../src/adjudication/procedures.js';
import {binding} from '../src/adjudication/engine.js';
import {scenarioDiagnostics} from '../src/adjudication/scenarioCorpus.js';
import {refineDiagnostic} from '../src/adjudication/diagnosticRefinement.js';
import {proposeRefinement} from '../src/adjudication/refine.js';
vi.mock('../src/adjudication/refine.js',()=>({proposeRefinement:vi.fn(async(p,packet,provider)=>{
 await provider.complete({system:'Fixed court contract',user:JSON.stringify(packet)});return {...p,version:p.version+1};
})}));
let old:string,dir:string;
const id='12345678-1234-1234-1234-123456789abc';
beforeEach(()=>{old=root();dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-diagnostic-refine-'));setRoot(dir);vi.clearAllMocks();});
afterEach(()=>{setRoot(old);fs.rmSync(dir,{recursive:true,force:true});});
function fixture(){
 const p=seed('conditions'),model='jev-1.13.0';
 fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture',jev:{model,mode:'shadow',policy:DEFAULT_POLICY}}));
 const cases=scenarioDiagnostics(p.family);
 const report={kind:'development-diagnostic',version:1,evaluator:'family-scenarios-v1',status:'completed',procedureHash:hash(p),model,binding:binding(p,DEFAULT_POLICY,model),
  rows:cases.map(c=>({baseId:c.baseId,packetHash:hash(c.packet),expected:c.expected,actual:c.expected}))};
 const target=report.rows.find(r=>r.expected==='needs_evidence')!;target.actual='unsatisfied';
 const file=path.join(dir,'.court/evaluations/diagnostics',id+'.json');fs.mkdirSync(path.dirname(file),{recursive:true});
 const save=()=>fs.writeFileSync(file,JSON.stringify(report));save();
 const provider={complete:vi.fn(async()=> 'proposal')};return {p,report,file,save,provider};
}
it('supplies both counterexamples and preserved successes with recomputed packets and saves provenance',async()=>{
 const f=fixture(),result=await refineDiagnostic(f.p,id,f.provider);
 expect(result.status).toBe('candidate');expect(proposeRefinement).toHaveBeenCalledTimes(1);
 const request=vi.mocked(f.provider.complete).mock.calls[0] as unknown as [{system:string;user:string}];
 expect(request[0].system).toBe('Fixed court contract');
 expect(request[0].user).toContain('court-development-evidence');
 expect(request[0].user).toContain('needs_evidence');expect(request[0].user).toContain('satisfied');
 if(result.status!=='candidate')throw new Error('Expected candidate');
 const provenance=JSON.parse(fs.readFileSync(path.join(dir,'.court/procedures/refinements',hash(result.candidate)+'.json'),'utf8'));
 expect(provenance.sourceHash).toBe(hash(f.report));expect(provenance.originalHash).toBe(hash(f.p));
 expect(result.observations).toBe(90);expect(fs.existsSync(path.join(dir,'.court/procedures'))?fs.readdirSync(path.join(dir,'.court/procedures')).filter(f=>f.startsWith('conditions-active')):[]).toEqual([]);
});
it.each(['label','packet','base','order','missing row','extra row','model','binding','procedure','pending','unknown actual'])(
 'rejects changed diagnostic %s without calling the bench',async change=>{
 const f=fixture();
 if(change==='label')f.report.rows[0].expected='invented';
 if(change==='packet')f.report.rows[0].packetHash=hash('invented');
 if(change==='base')f.report.rows[0].baseId='invented';
 if(change==='order')f.report.rows.reverse();
 if(change==='missing row')f.report.rows.pop();
 if(change==='extra row')f.report.rows.push(f.report.rows[0]);
 if(change==='model')f.report.model='jev-latest';
 if(change==='binding')f.report.binding=hash('changed');
 if(change==='procedure')f.report.procedureHash=hash('changed');
 if(change==='pending')f.report.status='pending';
 if(change==='unknown actual')f.report.rows[0].actual='invented';
 f.save();await expect(refineDiagnostic(f.p,id,f.provider)).rejects.toThrow();
 expect(proposeRefinement).not.toHaveBeenCalled();expect(f.provider.complete).not.toHaveBeenCalled();
});
it('does not manufacture refinement work when the diagnostic has no disagreements',async()=>{
 const f=fixture();f.report.rows.forEach(r=>r.actual=r.expected);f.save();
 expect((await refineDiagnostic(f.p,id,f.provider)).status).toBe('no-refinement-needed');
 expect(proposeRefinement).not.toHaveBeenCalled();
 await expect(refineDiagnostic(f.p,'../../private',f.provider)).rejects.toThrow('Invalid diagnostic ID');
});
