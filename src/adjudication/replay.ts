import { type Procedure,DecisionTraceSchema,CasePacketSchema,hash } from './types.js';
import { execute } from './engine.js';

export async function replayTrace(input:unknown,procedure:Procedure){
  const trace=DecisionTraceSchema.parse(input);
  if(trace.procedureHash!==hash(procedure))throw new Error('Replay procedure version mismatch');
  for(const entry of trace.entries)if(entry.question&&(
    hash(entry.question)!==entry.questionHash||
    hash({state:entry.state,question:entry.question,model:trace.model,procedure:trace.procedureHash})!==entry.inputHash
  ))throw new Error('Recorded question or input binding mismatch');
  const first=trace.entries[0];
  if(!first)throw new Error('Trace has no recorded provider response to replay');
  const packet=CasePacketSchema.parse((first.state as any).record);
  const replayed=await execute(packet,procedure,{model:trace.model,async ask(state,questions){
    const answers=Object.fromEntries(Object.entries(questions).map(([id,question])=>{
      const entry=trace.entries.find(e=>e.node===id&&e.inputHash===hash({state,question,model:trace.model,procedure:hash(procedure)}));
      if(!entry)throw new Error('Replay has no matching input/assumptions for '+id);
      return [id,entry.answer];
    }));
    return {answers,model:trace.model,ms:0,inputTokens:0};
  }},trace.policy,trace.policy.deadlineMs,trace.initialRounds);
  const matches=replayed.outcome===trace.outcome&&hash(replayed.path)===hash(trace.path)&&hash(replayed.entries.map(e=>({node:e.node,answer:e.answer,active:e.active})))===hash(trace.entries.map(e=>({node:e.node,answer:e.answer,active:e.active})));
  if(!matches)throw new Error('Trace did not replay to the same findings and disposition');
  return {matches:true,outcome:replayed.outcome,path:replayed.path};
}
