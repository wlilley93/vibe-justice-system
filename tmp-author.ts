import {withLock} from './src/lock.js';
import {readProcedure,saveCandidate} from './src/adjudication/registry.js';
import type {Procedure} from './src/adjudication/types.js';
const settle={id:'settle',question:{type:'choice' as const,instructions:'Evaluate the stated condition against the record and report only whether the condition is settled.',criteria:{yes:'established true',no:'established false',unknown:'neither established'}},dependencies:[] as string[],evidenceKinds:[],edges:{yes:'result',no:'result',unknown:'result'}};
const p:Procedure=readProcedure('conditions-evidence-v3',13);
const nodes=p.nodes.filter(n=>n.id!=='outer-left'&&n.id!=='outer-right').map(n=>n.id==='result'?{...n,dependencies:['match','settle']}:n);
nodes.push(settle as Procedure['nodes'][number]);
try{
 const candidate=await withLock('procedures refine',async()=>saveCandidate({...p,version:15,nodes},p));
 console.log('OK v'+candidate.version);
}catch(e){console.log('ERROR:',e instanceof Error?e.message:String(e));}
process.exit(0);

