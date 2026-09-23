import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {R} from '../paths.js';
import {ProcedureSchema,PolicySchema,hash} from './types.js';
import {BaselineIdentitySchema,ReportSchema} from './qualification.js';
import {qualificationCorpus} from './qualificationCorpus.js';
import {sentinelCases,sentinelIds} from './corpus.js';
import {binding} from './engine.js';

export const EvaluationManifestSchema=z.object({
 version:z.literal(1),procedure:ProcedureSchema,model:z.string(),baseline:BaselineIdentitySchema,policy:PolicySchema,
 population:z.string(),developmentCount:z.number().int().positive(),holdoutCount:z.number().int().positive(),
 developmentBases:z.array(z.string()),excludedBases:z.array(z.string()).default([]),salt:z.string(),frozenAt:z.string().datetime(),corpusDigest:z.string(),runtime:z.string(),
}).strict();
export type EvaluationManifest=z.infer<typeof EvaluationManifestSchema>;

/** Resume only the same executable, prompts, configuration and jurisdiction.
 * Runtime records and build caches are deliberately outside this fingerprint. */
export function evaluationRuntimeDigest(){
 const files:Record<string,string>={};
 const walk=(directory:string,prefix:string,extension?:string)=>{
  if(!fs.existsSync(directory))return;
  for(const entry of fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   const file=path.join(directory,entry.name),key=prefix+'/'+entry.name;
   if(entry.isSymbolicLink())throw new Error('Evaluation input symlink is unsupported');
   if(entry.isDirectory())walk(file,key,extension);
   else if(!extension||entry.name.endsWith(extension))files[key]=fs.readFileSync(file).toString('base64');
  }
 };
 walk(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),'runtime',import.meta.url.endsWith('.ts')?'.ts':'.js');
 for(const dir of ['.justice','prompts','record'])walk(R(dir),dir);
 for(const file of ['law/genesis.md','vjs.config.json','lean/Vjs.lean','lean/lakefile.toml','lean/lake-manifest.json','lean/lean-toolchain'])
  if(fs.existsSync(R(file)))files[file]=fs.readFileSync(R(file)).toString('base64');
 // GateEval files are temporary read-only probes, not authority or build inputs.
 for(const file of ['Book.lean','Examples.lean','Publication.lean'])if(fs.existsSync(R('lean','Vjs',file)))
  files['lean/Vjs/'+file]=fs.readFileSync(R('lean','Vjs',file)).toString('base64');
 return hash({files,node:process.versions.node});
}

export function frozenCases(manifest:EvaluationManifest){
 const corpus=qualificationCorpus(manifest.procedure.family,manifest.developmentCount,manifest.holdoutCount,manifest.salt,manifest.excludedBases);
 if(corpus.population!==manifest.population||hash({development:corpus.development,holdout:corpus.holdout})!==manifest.corpusDigest||
  hash(corpus.development.map(c=>c.baseId))!==hash(manifest.developmentBases))throw new Error('Frozen evaluation corpus changed');
 return [...sentinelCases(manifest.procedure.family),...corpus.holdout];
}

/** Previously exposed cases cannot silently become a new untouched holdout. */
export function previouslyExposedBases():string[]{
 const directory=R('.court','evaluations'),seen=new Set<string>();
 if(!fs.existsSync(directory))return [];
 const workflows=path.join(directory,'workflows');
 if(fs.existsSync(workflows))for(const entry of fs.readdirSync(workflows,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^[a-f0-9]{64}$/.test(entry.name))continue;
  const manifest=JSON.parse(fs.readFileSync(path.join(workflows,entry.name,'manifest.json'),'utf8'));
  if(hash(manifest)!==entry.name||!Array.isArray(manifest.development))throw new Error('Workflow exposure manifest changed');
  for(const c of manifest.development){if(typeof c.baseId!=='string')throw new Error('Malformed workflow exposure');seen.add(c.baseId);}
 }
 const split=path.join(directory,'split');
 if(fs.existsSync(split))for(const entry of fs.readdirSync(split,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^[a-f0-9]{64}$/.test(entry.name))continue;
  const file=path.join(split,entry.name,'manifest.json');
  if(!fs.existsSync(file))throw new Error('Split evaluation exposure manifest missing');
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!Array.isArray(manifest.plan?.cases))throw new Error('Split evaluation identities unavailable');
  for(const c of manifest.plan.cases){if(typeof c.baseId!=='string')throw new Error('Malformed split evaluation identity');seen.add(c.baseId);}
 }
 const diagnostics=path.join(directory,'diagnostics');
 if(fs.existsSync(diagnostics))for(const file of fs.readdirSync(diagnostics).filter(name=>name.endsWith('.json'))){
  if(fs.lstatSync(path.join(diagnostics,file)).isSymbolicLink())throw new Error('Diagnostic exposure symlink is unsupported');
  const data=JSON.parse(fs.readFileSync(path.join(diagnostics,file),'utf8'));
  if(!Array.isArray(data.rows))throw new Error('Prior diagnostic case identities unavailable');
  for(const row of data.rows){if(typeof row.baseId!=='string')throw new Error('Malformed diagnostic case identity');seen.add(row.baseId);}
 }
 // Directory-based experiments retain their reports beside private requests and
 // responses. Planned cases count as exposed even when no result was completed.
 // Conservatively collect every explicit baseId in these reports: their format
 // is diagnostic-specific, and neither status nor a qualification flag erases
 // exposure. Do not read arbitrary payload files or follow custody symlinks.
 const collectDiagnosticIds=(value:unknown):void=>{
  if(!value||typeof value!=='object')return;
  for(const [key,child] of Object.entries(value)){
   if(key==='baseId'){
    if(typeof child!=='string'||!child.length)throw new Error('Malformed diagnostic case identity');
    seen.add(child);
   }else collectDiagnosticIds(child);
  }
 };
 const nestedDiagnostics=(dir:string):void=>{
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   const file=path.join(dir,entry.name);
   if(entry.isSymbolicLink())throw new Error('Diagnostic exposure symlink is unsupported');
   if(entry.isDirectory())nestedDiagnostics(file);
   else if(entry.name==='report.json')collectDiagnosticIds(JSON.parse(fs.readFileSync(file,'utf8')));
  }
 };
 if(fs.existsSync(diagnostics))for(const entry of fs.readdirSync(diagnostics,{withFileTypes:true})){
  if(entry.isSymbolicLink())throw new Error('Diagnostic exposure symlink is unsupported');
  if(entry.isDirectory())nestedDiagnostics(path.join(diagnostics,entry.name));
 }
 for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^[a-f0-9]{64}$/.test(entry.name))continue;
  const run=path.join(directory,entry.name);
  const add=(value:unknown)=>{if(typeof value!=='string')throw new Error('Malformed prior evaluation case identity');seen.add(value);};
  const developmentFile=path.join(run,'development.json');
  if(fs.existsSync(developmentFile)){
   const development=JSON.parse(fs.readFileSync(developmentFile,'utf8'));
   if(!Array.isArray(development.bases))throw new Error('Prior development identities unavailable');
   development.bases.forEach(add);
  }
  const manifestFile=path.join(run,'manifest.json');
  if(fs.existsSync(manifestFile)){
   const manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
   if(!Array.isArray(manifest.developmentBases))throw new Error('Prior evaluation development identities unavailable');
   manifest.developmentBases.forEach(add);
  }
  const reportFile=path.join(run,'report.json');
  if(fs.existsSync(reportFile)){
   const report=JSON.parse(fs.readFileSync(reportFile,'utf8'));
   if(!Array.isArray(report.rows))throw new Error('Prior evaluation case identities unavailable');
   report.rows.forEach((row:{baseId:unknown})=>add(row.baseId));
  }
  const failureFile=path.join(run,'failure.json');
  if(fs.existsSync(failureFile))add(JSON.parse(fs.readFileSync(failureFile,'utf8')).baseId);
  const cases=path.join(run,'cases');
  if(fs.existsSync(cases))for(const file of fs.readdirSync(cases))if(/^[a-f0-9]{64}$/.test(file))add(file);
 }
 return [...seen].sort();
}

export function validateEvaluationResume(id:string,input:unknown,reportInput:unknown,runtime:string){
 const manifest=EvaluationManifestSchema.parse(input),report=ReportSchema.parse(reportInput);
 if(!/^[a-f0-9]{64}$/.test(id)||hash(manifest)!==id)throw new Error('Evaluation manifest digest changed');
 if(runtime!==manifest.runtime)throw new Error('Evaluation runtime or authority changed; fresh qualification required');
 const tests=frozenCases(manifest),p=manifest.procedure;
 if(report.binding!==binding(p,manifest.policy,manifest.model)||report.model!==manifest.model||report.procedureHash!==hash(p)||
  hash(report.baseline)!==hash(manifest.baseline)||report.frozenAt!==manifest.frozenAt||
  hash(report.developmentBases)!==hash(manifest.developmentBases)||Date.parse(report.startedAt)<Date.parse(manifest.frozenAt)||
  hash(report.mandatorySentinels)!==hash(sentinelIds(p.family)))throw new Error('Evaluation report no longer matches its freeze');
 if(report.rows.length>tests.length)throw new Error('Evaluation report has extra cases');
 let failedSentinel:string|undefined;
 report.rows.forEach((row,i)=>{
  const test=tests[i];
  if(row.baseId!==test.baseId||row.packetHash!==hash(test.packet)||row.split!==test.split||row.expected!==test.expected||
   row.binding!==report.binding||hash(row.baseline)!==hash(manifest.baseline)||!row.verifiedFiling||row.exactHit||row.mechanical)
   throw new Error('Completed evaluation prefix changed');
  if(test.split==='sentinel'&&row.actual!==test.expected)failedSentinel=test.baseId;
 });
 return {manifest,report,tests,failedSentinel};
}
