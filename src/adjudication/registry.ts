import fs from 'node:fs';
import { R } from '../paths.js';
import { atomicJson } from '../court/transaction.js';
import { type Family, type Procedure, type Policy, hash, Id } from './types.js';
import { seed, validateProcedure, validateRefinement } from './procedures.js';
import { type EvaluationReport, assessReport } from './qualification.js';
import {SplitQualificationSchema,assessSplitQualification,servingQualified,writeServingVerdict,type SplitQualification} from './splitQualification.js';
import { binding } from './engine.js';

const dir=()=>R('.court','procedures');
/** One activation per family PER decision model, so a qualified cloud-Jev
 * procedure and a qualified local-model procedure can both be retained and a
 * deployment chooses between them by configuring its decision model. The
 * legacy unsuffixed file is still read for older jurisdictions. */
const modelKey=(model:string)=>{if(typeof model!=='string'||!/^[\x20-\x7e]{1,120}$/.test(model))throw new Error('Invalid decision model identifier');return model.replace(/[^A-Za-z0-9._-]/g,'-');};
const activeFileFor=(family:Family,model:string)=>R('.court','procedures',`${family}-active-${modelKey(model)}.json`);
const activeFiles=(family:Family)=>{if(!fs.existsSync(dir()))return [];return fs.readdirSync(dir()).filter(f=>f===`${family}-active.json`||(f.startsWith(`${family}-active-`)&&f.endsWith('.json'))).sort().map(f=>R('.court','procedures',f));};
const filename=(id:string,version:number)=>{Id.parse(id);if(!Number.isSafeInteger(version)||version<1)throw new Error('Invalid version');return R('.court','procedures',`${id}-v${version}.json`);};
export function saveCandidate(value:unknown,original?:Procedure):Procedure {
  const p=original?validateRefinement(value,original):validateProcedure(value), file=filename(p.id,p.version);
  if(fs.existsSync(file)&&hash(JSON.parse(fs.readFileSync(file,'utf8')))!==hash(p))throw new Error('Procedure versions are immutable');
  atomicJson(file,p);return p;
}
export function readProcedure(id:string,version:number):Procedure{return validateProcedure(JSON.parse(fs.readFileSync(filename(id,version),'utf8')));}
export function initialiseProcedures():Procedure[]{return (['completion','scope','conditions'] as Family[]).map(f=>saveCandidate(seed(f)));}
export function activate(p:Procedure,policy:Policy,model:string,report:EvaluationReport){
  const measured=assessReport(report,p,policy,model);
  const assessment={...measured,qualified:false,reasons:[...measured.reasons,'Legacy coupled reports require fresh split qualification']};
  const digest=hash(report);atomicJson(R('.court','procedures','reports',digest+'.json'),report);
  return assessment;
}
export function activateSplit(p:Procedure,policy:Policy,model:string,input:SplitQualification,runtime:string){
  const report=SplitQualificationSchema.parse(input),assessment=assessSplitQualification(report,p,policy,model,runtime);
  const digest=hash(report);atomicJson(R('.court','procedures','reports',digest+'.json'),report);
  if(assessment.qualified){
    const activeFile=activeFileFor(p.family,model);
    const previous=fs.existsSync(activeFile)?JSON.parse(fs.readFileSync(activeFile,'utf8')):null;
    if(previous?.suspended&&previous.report===digest)return {...assessment,qualified:false,reasons:['Suspended qualification requires fresh evidence']};
    if(previous?.id===p.id&&previous.version>p.version)return {...assessment,qualified:false,reasons:['A newer procedure version is already active']};
    saveCandidate(p);
    atomicJson(activeFile,{id:p.id,version:p.version,binding:binding(p,policy,model),model,report:digest,suspended:false});
    // Record the serving verdict once, on the complete evidence. Serving then
    // reads it instead of reassessing a ten megabyte certificate per case.
    writeServingVerdict({report:digest,procedure:hash(p),binding:binding(p,policy,model),model,
     baseline:report.evaluation.plan.baseline.requestedModel,qualified:true,reasons:[]});
  }
  return assessment;
}
export function activeProcedure(family:Family,policy:Policy,model:string,baselineModel:string):Procedure|null {
  const candidate=[activeFileFor(family,model),...activeFiles(family)];
  const file=candidate.find(f=>{try{const a=JSON.parse(fs.readFileSync(f,'utf8'));return a&&!a.suspended&&a.model===model;}catch{return false;}});
  if(!file)return null;
  try{
    const active=JSON.parse(fs.readFileSync(file,'utf8'));if(active.suspended||active.model!==model)return null;
    const p=readProcedure(active.id,active.version);if(p.family!==family||active.binding!==binding(p,policy,model))return null;
    if(!/^[a-f0-9]{64}$/.test(active.report))return null;
    // The certificate itself is validated once at activation, where its own
    // evidence is in hand. Serving reads the recorded verdict for exactly these
    // inputs: the report hash, the procedure hash, the binding and the baseline.
    // Every one of them is content-addressed, so a changed input cannot reuse it.
    if(!servingQualified({report:active.report,procedure:hash(p),binding:active.binding,model,baseline:baselineModel}))return null;
    return p;
  }catch{return null;}
}
export function suspend(family:Family,reason:string,expectedBinding?:string):void {
  // A binding pins procedure, policy and decision model together, so suspension
  // by binding marks exactly the activation the failed evidence belongs to.
  for(const file of activeFiles(family)){
    let active;try{active=JSON.parse(fs.readFileSync(file,'utf8'));}catch{continue;}
    if(expectedBinding&&active?.binding!==expectedBinding)continue;
    atomicJson(file,{...active,suspended:true,reason,suspendedAt:new Date().toISOString()});
  }
}
export function listProcedures(){
  if(!fs.existsSync(dir()))return [];
  return fs.readdirSync(dir()).filter(f=>/-v\d+\.json$/.test(f)).map(f=>JSON.parse(fs.readFileSync(R('.court','procedures',f),'utf8')) as Procedure);
}
