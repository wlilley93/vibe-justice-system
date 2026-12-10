// §11.5 appeal: three personas + synthesis; if not upheld, supersede via the kernel.
import fs from "node:fs";
import { readIndex, readJudgment, fileRuling, markOverturned } from "./court/store.js";
import { appeal } from "./court/bench.js";
import { getProvider, loadConfig } from "./llm/provider.js";
import { kernelAllocator, enactOverturn } from "./kernel/bridge.js";
import { justice } from "./paths.js";

export interface AppealOutcome {
  citation: string;
  upheld: boolean;
  /** The citation of the ruling that replaced it, when it was overturned. */
  supersededBy: string | null;
  ruling: string;
  reasoning: string;
}

/**
 * Returns what happened and prints nothing. It used to `console.log` its outcome, which
 * went to stdout ahead of the `--json` envelope and made the envelope unparseable; the
 * caller now reports through `say`, like every other command.
 */
export async function runAppeal(citation: string, grounds: string): Promise<AppealOutcome> {
  const row = readIndex().find(r => r.citation === citation);
  if (!row) throw new Error("citation not found in citator: " + citation);
  const j = readJudgment(row.file);
  if (!j) throw new Error("judgment file unreadable: " + row.file);
  // Only standing law can be appealed. An overturned ruling used to be appealable again:
  // the second appeal enacted a second supersession of the same citation and filed a second
  // replacement, leaving two standing rulings on one question key.
  if (!j.status.startsWith("standing")) {
    const by = j.status.replace(/^overturned:/, "");
    throw Object.assign(new Error(
      `${citation} is not standing (${j.status}). Appeal the ruling that replaced it` +
      (by !== j.status ? `: ${by}` : "") + "."
    ), { code: 1 });
  }

  const cfg = loadConfig();
  const provider = await getProvider(cfg);
  const out = await appeal(provider, cfg, j.caseId || "appeal", {
    citation, question: j.question ?? "", ruling: j.ruling ?? ""
  }, grounds);
  if (out.upheld)
    return { citation, upheld: true, supersededBy: null, ruling: j.ruling ?? "", reasoning: out.reasoning };

  const payload = {
    question: j.question ?? "", facts: j.facts ?? "", ruling: out.ruling, reasoning: out.reasoning,
    lawApplied: ["appeal of " + citation]
  };
  let newCitation: string;
  if (fs.existsSync(justice("book.json"))) {
    // The supersession is enacted first; the payload judgment then takes the citation the
    // kernel accepted.
    newCitation = await enactOverturn(citation, j.questionKey);
    await fileRuling({ async allocate() { return newCitation; } }, "appeals-court", j.questionKey, j.caseId, payload);
  } else {
    newCitation = (await fileRuling(await kernelAllocator(), "appeals-court", j.questionKey, j.caseId, payload)).citation;
  }
  markOverturned(citation, newCitation);
  return { citation, upheld: false, supersededBy: newCitation, ruling: out.ruling, reasoning: out.reasoning };
}
