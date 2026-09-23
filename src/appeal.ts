import {readIntakeRecord} from './adjudication/intakeRecord.js';
// §11.5 appeal: three personas + synthesis; if not upheld, supersede via the kernel.
import fs from "node:fs";
import { readIndex, readJudgment, fileRuling, markOverturned } from "./court/store.js";
import { appeal } from "./court/bench.js";
import { getProvider, loadConfig } from "./llm/provider.js";
import { kernelAllocator, enactOverturn } from "./kernel/bridge.js";
import { justice, R } from "./paths.js";
import { filingTransaction } from './court/transaction.js';
import { say } from './out.js';

export async function runAppeal(citation: string, grounds: string): Promise<{citation:string;upheld:boolean;replacement?:string}> {
  const cfg = loadConfig();
  const row = readIndex().find(r => r.citation === citation);
  if (!row) throw new Error("citation not found in citator: " + citation);
  const j = readJudgment(row.file);
  if (!j) throw new Error("judgment file unreadable: " + row.file);
  const traceId=j.execution?.trace;
  const privateRecord=j.execution?.packetHash&&/^[a-f0-9]{64}$/.test(j.execution.packetHash)?R('.court','cases',j.execution.packetHash+'.json'):null;
  const traceFile=traceId&&/^[a-f0-9]{64}$/.test(traceId)?R('.court','traces',traceId+'.json'):null;
  if(j.execution?.packetHash&&(!privateRecord||!fs.existsSync(privateRecord)))throw Object.assign(new Error('Original case evidence is unavailable; appeal remains pending'),{code:8});
  if(traceId&&(!traceFile||!fs.existsSync(traceFile)))throw Object.assign(new Error('Original decision trace is unavailable; appeal remains pending'),{code:8});
  try {
  const intake=j.execution?.intake?readIntakeRecord(j.execution.intake):undefined;
  const provider = await getProvider(cfg);
  const out = await appeal(provider, cfg, j.caseId || "appeal", {
    citation, question: j.question ?? "", ruling: j.ruling ?? "", facts:privateRecord&&fs.existsSync(privateRecord)?fs.readFileSync(privateRecord,'utf8'):j.facts,
    reasoning:j.reasoning,lawApplied:j.lawApplied,intake:intake?JSON.stringify(intake):undefined,trace:traceFile&&fs.existsSync(traceFile)?fs.readFileSync(traceFile,'utf8'):undefined,
  }, grounds);
  if (out.upheld) { say("UPHELD — the original ruling stands.\n" + out.reasoning); return {citation,upheld:true}; }
  return await filingTransaction(async()=>{
  let newCitation: string;
  if (fs.existsSync(justice("book.json"))) newCitation = await enactOverturn(citation, j.questionKey);
  else {
    const alloc = await kernelAllocator();
    newCitation = (await fileRuling(alloc, "appeals-court", j.questionKey, j.caseId, {
      question: j.question ?? "", facts: j.facts ?? "", ruling: out.ruling, reasoning: out.reasoning,
      lawApplied: ["appeal of " + citation],execution:{...j.execution,method:'traditional',verified:true}
    })).citation;
  }
  if (fs.existsSync(justice("book.json"))) {
    // payload judgment for the superseding ruling
    const alloc = { async allocate() { return newCitation; } };
    await fileRuling(alloc as any, "appeals-court", j.questionKey, j.caseId, {
      question: j.question ?? "", facts: j.facts ?? "", ruling: out.ruling, reasoning: out.reasoning,
      lawApplied: ["appeal of " + citation],execution:{...j.execution,method:'traditional',verified:true}
    });
  }
  markOverturned(citation, newCitation);
  say(`OVERTURNED — ${citation} superseded by ${newCitation}`);
  return {citation,upheld:false,replacement:newCitation};
  });
  } catch(error) {
    throw Object.assign(new Error('Appeal remains pending: '+(error instanceof Error?error.message:'Court unavailable')),{code:8});
  }
}
