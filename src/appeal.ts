import {readIntakeRecord} from './adjudication/intakeRecord.js';
// §11.5 appeal: three personas + synthesis; if not upheld, supersede via the kernel.
import fs from "node:fs";
import { readIndex, readJudgment, fileRuling, markOverturned, interimAllocator } from "./court/store.js";
import { appeal } from "./court/bench.js";
import { APPEAL_PERSONAS, SUPREME_PERSONAS } from "./court/personas.js";
import { getProvider, loadConfig, type Config } from "./llm/provider.js";
import { kernelAllocator, enactOverturn } from "./kernel/bridge.js";
import { justice, R } from "./paths.js";
import { filingTransaction } from './court/transaction.js';
import { say } from './out.js';

export interface AppealOutcome { citation: string; upheld: boolean; replacement?: string; tier: 'appeals' | 'supreme'; reasoning?: string; ruling?: string }

/** Every appellate outcome, upheld or not, so a further appeal can find the Court of Appeal's decision. */
function recordAppeal(o: AppealOutcome & { grounds: string }) {
  fs.mkdirSync(R('.court'), { recursive: true });
  fs.appendFileSync(R('.court', 'appeals.jsonl'), JSON.stringify({ ...o, at: new Date().toISOString() }) + '\n');
}
export function appealHistory(citation: string): (AppealOutcome & { grounds: string; at: string })[] {
  const f = R('.court', 'appeals.jsonl'); if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => x.citation === citation || x.replacement === citation);
}

/** Supreme Court jurisdiction: a Court of Appeal ruling, or a ruling the Court of Appeal upheld. */
export function supremeEligible(citation: string, court: string): boolean {
  if (court === 'appeals-court') return true;
  return appealHistory(citation).some(x => x.tier === 'appeals' && x.upheld && x.citation === citation);
}

export async function runAppeal(citation: string, grounds: string, opts: { supreme?: boolean; config?: Config } = {}): Promise<AppealOutcome> {
  const cfg = opts.config ?? loadConfig();
  const tier = opts.supreme ? 'supreme' as const : 'appeals' as const;
  const row = readIndex().find(r => r.citation === citation);
  if (!row) throw new Error("citation not found in citator: " + citation);
  const j = readJudgment(row.file);
  if (!j) throw new Error("judgment file unreadable: " + row.file);
  if (j.execution?.method === 'recorded-will') throw new Error(`${citation} records a decision Will made himself; it is not appealable to the bench (Will can overrule it)`);
  if (!j.status.startsWith('standing')) throw new Error(`${citation} is ${j.status}; only a standing ruling can be appealed`);
  if (opts.supreme && !supremeEligible(citation, row.court)) throw new Error(`The Supreme Court hears appeals from the Court of Appeal: ${citation} has not been to the Court of Appeal`);
  if (!opts.supreme && row.court === 'supreme-court') throw new Error('A Supreme Court ruling cannot be appealed to the Court of Appeal');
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
  }, opts.supreme ? `[Supreme Court of the Jellytot court, five-judge panel; a ruling here binds every jurisdiction] ${grounds}` : grounds,
  opts.supreme ? SUPREME_PERSONAS : APPEAL_PERSONAS);
  if (out.upheld) { say("UPHELD — the original ruling stands.\n" + out.reasoning); const o={citation,upheld:true,tier,reasoning:out.reasoning,ruling:out.ruling}; recordAppeal({...o,grounds}); return o; }
  if (opts.supreme) return await filingTransaction(async()=>{
    const { registry } = await import('./jurisdiction.js');
    const code = registry()?.supremeCode ?? 'JSC';
    const filed = await fileRuling(interimAllocator(code), "supreme-court", j.questionKey, j.caseId, {
      question: j.question ?? "", facts: j.facts ?? "", ruling: out.ruling, reasoning: out.reasoning,
      lawApplied: ["supreme court appeal of " + citation], execution: {...j.execution, method:'traditional', verified:true}
    });
    markOverturned(citation, filed.citation);
    say(`OVERTURNED (Supreme Court) — ${citation} superseded by ${filed.citation}`);
    const o={citation,upheld:false,replacement:filed.citation,tier,reasoning:out.reasoning,ruling:out.ruling}; recordAppeal({...o,grounds}); return o;
  });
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
  const o={citation,upheld:false,replacement:newCitation,tier,reasoning:out.reasoning,ruling:out.ruling}; recordAppeal({...o,grounds}); return o;
  });
  } catch(error) {
    throw Object.assign(new Error('Appeal remains pending: '+(error instanceof Error?error.message:'Court unavailable')),{code:8});
  }
}
