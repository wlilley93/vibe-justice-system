import fs from 'node:fs';
import { R } from '../paths.js';
import { atomicJson } from '../court/transaction.js';
import { type Family, type Procedure, type Policy, hash, Id } from './types.js';
import { seed, validateProcedure, validateRefinement } from './procedures.js';
import { type EvaluationReport, assessReport, ReportSchema } from './qualification.js';
import { binding } from './engine.js';

const dir=()=>R('.court','procedures');
const filename=(id:string,version:number)=>{Id.parse(id);if(!Number.isSafeInteger(version)||version<1)throw new Error('Invalid version');return R('.court','procedures',`${id}-v${version}.json`);};
export function saveCandidate(value:unknown,original?:Procedure):Procedure {
  const p=original?validateRefinement(value,original):validateProcedure(value), file=filename(p.id,p.version);
  if(fs.existsSync(file)&&hash(JSON.parse(fs.readFileSync(file,'utf8')))!==hash(p))throw new Error('Procedure versions are immutable');
  atomicJson(file,p);return p;
}
export function readProcedure(id:string,version:number):Procedure{return validateProcedure(JSON.parse(fs.readFileSync(filename(id,version),'utf8')));}
export function initialiseProcedures():Procedure[]{return (['completion','scope','conditions'] as Family[]).map(f=>saveCandidate(seed(f)));}
export function activate(p:Procedure,policy:Policy,model:string,report:EvaluationReport){
  const assessment=assessReport(report,p,policy,model);
  const digest=hash(report);atomicJson(R('.court','procedures','reports',digest+'.json'),report);
  if(assessment.qualified){
    saveCandidate(p);
    atomicJson(R('.court','procedures',p.family+'-active.json'),{id:p.id,version:p.version,binding:binding(p,policy,model),model,report:digest,suspended:false});
  }
  return assessment;
}
export function activeProcedure(family:Family,policy:Policy,model:string,baselineModel:string):Procedure|null {
  const file=R('.court','procedures',family+'-active.json');if(!fs.existsSync(file))return null;
  try{
    const active=JSON.parse(fs.readFileSync(file,'utf8'));if(active.suspended||active.model!==model)return null;
    const p=readProcedure(active.id,active.version);if(p.family!==family||active.binding!==binding(p,policy,model))return null;
    if(!/^[a-f0-9]{64}$/.test(active.report))return null;
    const report=ReportSchema.parse(JSON.parse(fs.readFileSync(R('.court','procedures','reports',active.report+'.json'),'utf8')));
    if(report.baseline.requestedModel!==baselineModel)return null;
    if(hash(report)!==active.report||!assessReport(report,p,policy,model).qualified)return null;
    return p;
  }catch{return null;}
}
export function suspend(family:Family,reason:string,expectedBinding?:string):void {
  const file=R('.court','procedures',family+'-active.json');if(!fs.existsSync(file))return;
  const active=JSON.parse(fs.readFileSync(file,'utf8'));if(expectedBinding&&active.binding!==expectedBinding)return;atomicJson(file,{...active,suspended:true,reason,suspendedAt:new Date().toISOString()});
}
export function listProcedures(){
  if(!fs.existsSync(dir()))return [];
  return fs.readdirSync(dir()).filter(f=>/-v\d+\.json$/.test(f)).map(f=>JSON.parse(fs.readFileSync(R('.court','procedures',f),'utf8')) as Procedure);
}
