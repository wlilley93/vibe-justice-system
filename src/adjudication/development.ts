import {type Procedure,type DecisionTrace,hash} from './types.js';
import {branchAnswer,routeAnswer} from './engine.js';
import {CONTRACTS} from './procedures.js';

/** Raising the threshold can only retain a recorded binding path or refer
 * earlier. It cannot invent answers for branches not observed at the permissive
 * threshold. Confidence gates apply to routing and mandatory findings, not every
 * dependency that contributes fallible context to another question. */
export function outcomeAtThreshold(observed:{actual:string;trace?:DecisionTrace},p:Procedure,threshold:number):string{
 if(!Number.isFinite(threshold)||threshold<p.threshold||threshold>1)throw new Error('Development replay cannot lower the observed threshold');
 const trace=observed.trace;
 if(!trace?.outcome.startsWith('@decide:'))return observed.actual;
 if(trace.procedureHash!==hash(p)||trace.outcome.slice(8)!==observed.actual)throw new Error('Development trace binding mismatch');
 const contract=CONTRACTS[p.family],required={fit:'yes',match:'yes',result:observed.actual===contract.outcomes[0]?'yes':'no'};
 for(const [id,value] of Object.entries(required)){
  const entry=trace.entries.find(e=>e.node===id);
  if(!trace.path.includes(id)||!entry||branchAnswer(entry.answer,threshold)!==value)return 'refer';
 }
 for(const [index,id] of trace.path.entries()){
  const node=p.nodes.find(n=>n.id===id),entry=trace.entries.find(e=>e.node===id);
  if(!node||!entry)throw new Error('Incomplete development trace');
  if(routeAnswer(node.edges,entry.answer,threshold)!==(trace.path[index+1]??trace.outcome))return 'refer';
 }
 return observed.actual;
}
