// §21.6: from M11 the citation allocator IS the kernel book — filing a ruling enacts
// its spine. Missing books or failed verification leave adjudication pending.
import fs from "node:fs";
import { type Allocator, interimAllocator } from "../court/store.js";
import { loadConfig } from "../llm/provider.js";
import { justice } from "../paths.js";

/** Jellytot scopes other than Lexby keep citations but no Lean book or gate. */
export function leanFree(): boolean { return loadConfig().jellytot?.leanAndGate === false; }

export async function kernelAllocator(): Promise<Allocator> {
  const cfg = loadConfig();
  if (cfg.jellytot?.leanAndGate === false) return interimAllocator(cfg.citationCourtCode);
  if (!fs.existsSync(justice("book.json"))) throw Object.assign(new Error('A verified jurisdiction book is required to file a ruling'), {code:8});
  const { readBook, nextOrdinal } = await import("./book.js");
  const { enact } = await import("./enact.js");
  return {
    async allocate(court, questionKey, caseId) {
      const entries = readBook();
      const year = new Date().getFullYear();
      const ordinal = nextOrdinal(entries);
      const slug = `ruling${year}N${ordinal}`;
      const res = await enact({
        year, ordinal, slug, kind: "ruling", rule: { type: "free" },
        entrenched: false, supersedes: [],
        authority: { type: "derived", parent: { year: 2026, ordinal: 1 } },
        title: `Ruling on ${questionKey}`, summary: `Filed from case ${caseId} (${court}). Payload in .justice/judgments/.`
      });
      if (!res.ok) throw Object.assign(new Error(`enactment failed for ${slug}: ${res.diagnostics}`), { code: 4 });
      // The court code comes from config, never a literal. `interimAllocator` already
      // read it; this path did not, so any second jurisdiction would have minted VJS
      // citations regardless of its own configuration.
      return `[${year}] ${cfg.citationCourtCode} ${ordinal}`;
    }
  };
}

// appeal = supersession (§21.6)
export async function enactOverturn(originalCitation: string, questionKey: string): Promise<string> {
  const { readBook, nextOrdinal } = await import("./book.js");
  const { enact } = await import("./enact.js");
  const m = originalCitation.match(/^\[(\d+)\]\s+\S+\s+(\d+)$/);
  if (!m) throw new Error("bad citation: " + originalCitation);
  // Lean-free courts: the Court of Appeal files in the original ruling's own series, so a
  // jurisdiction-limited ruling stays limited ([2026] D3 1 -> [2026] D3 3).
  if (leanFree()) return interimAllocator(originalCitation.match(/^\[\d+\]\s+(\S+)\s+\d+$/)![1]).allocate("appeals-court", questionKey, "appeal");
  const entries = readBook();
  const year = new Date().getFullYear();
  const ordinal = nextOrdinal(entries);
  const res = await enact({
    year, ordinal, slug: `ruling${year}N${ordinal}`, kind: "ruling", rule: { type: "free" },
    entrenched: false, supersedes: [{ year: Number(m[1]), ordinal: Number(m[2]) }],
    authority: { type: "derived", parent: { year: 2026, ordinal: 1 } },
    title: `Appeal ruling on ${questionKey}`, summary: `Supersedes ${originalCitation}.`
  });
  if (!res.ok) throw Object.assign(new Error(`appeal enactment failed: ${res.diagnostics}`), { code: 4 });
  return `[${year}] ${loadConfig().citationCourtCode} ${ordinal}`;
}
