// §21.5: enactment protocol — snapshot -> regen -> build -> keep/rollback.
import fs from "node:fs";
import path from "node:path";
import { execa } from "execa";
import { readBook, writeBook, renderBook, renderExamples, citeOf, type BookEntry } from "./book.js";
import { requireKernel } from "../lean/runner.js";
import { loadConfig } from "../llm/provider.js";
import { leanDir, leanFile, recordDir, lawDir } from "../paths.js";

// Functions, not module-level consts (evaluated at import time, before --root resolves).
const BOOK_LEAN = () => leanFile("Vjs/Book.lean");
const EXAMPLES_LEAN = () => leanFile("Vjs/Examples.lean");

export interface EnactResult { ok: boolean; citation: string; diagnostics?: string }

function nextRecordNumber(): string {
  const files = fs.existsSync(recordDir()) ? fs.readdirSync(recordDir()).filter(f => /^\d{4}\.md$/.test(f)) : [];
  const max = files.reduce((a, f) => Math.max(a, Number(f.slice(0, 4))), 0);
  return String(max + 1).padStart(4, "0");
}

export async function enact(entry: BookEntry): Promise<EnactResult> {
  // First, before anything is read or written. Enactment used to DEFER here: it wrote the
  // book, returned ok, and left a ledger line nobody replayed, so a ruling was filed as
  // standing -- and an appeal's supersession took effect -- with no kernel check at all.
  // The gate already fails closed without Lean; the door law enters through must too.
  await requireKernel(`${citeOf(entry)} cannot be enacted`);

  const before = readBook();
  // TS pre-checks (a courtesy; the kernel is the authority)
  if (before.some(e => e.slug === entry.slug)) throw new Error(`slug not fresh: ${entry.slug}`);
  if (before.some(e => e.year === entry.year && e.ordinal === entry.ordinal))
    throw new Error(`citation not fresh: ${citeOf(entry)}`);
  if (entry.rule.type !== "free" && !entry.vectors)
    throw new Error(`unfalsifiable law refused: ${citeOf(entry)} needs deny+allow vectors (Art. 8)`);

  const bookPrev = fs.existsSync(BOOK_LEAN()) ? fs.readFileSync(BOOK_LEAN(), "utf8") : null;
  const exPrev = fs.existsSync(EXAMPLES_LEAN()) ? fs.readFileSync(EXAMPLES_LEAN(), "utf8") : null;

  // The ledger is written LAST. It is the source every other file is rendered from, so it
  // must never name an instrument the kernel has not accepted. Writing it first meant a
  // process killed during the build left an unchecked entry in the book of record; now the
  // worst a crash leaves is generated Lean ahead of the ledger, which `doctor` reports and
  // the next enactment overwrites.
  const after = [entry, ...before];
  fs.writeFileSync(BOOK_LEAN(), renderBook(after));
  fs.writeFileSync(EXAMPLES_LEAN(), renderExamples(after));

  const r = await execa("lake", ["build", "Vjs"],
    { cwd: leanDir(), timeout: loadConfig().leanTimeoutMs ?? 120000, reject: false });
  if (r.exitCode === 0) {
    writeBook(after);
    writeSideEffects(entry);
    return { ok: true, citation: citeOf(entry) };
  }
  // rollback: the enactment never happened
  if (bookPrev !== null) fs.writeFileSync(BOOK_LEAN(), bookPrev); else fs.rmSync(BOOK_LEAN(), { force: true });
  if (exPrev !== null) fs.writeFileSync(EXAMPLES_LEAN(), exPrev); else fs.rmSync(EXAMPLES_LEAN(), { force: true });
  return { ok: false, citation: citeOf(entry), diagnostics: (r.stdout + "\n" + r.stderr).slice(-4000) };
}

function writeSideEffects(entry: BookEntry): void {
  fs.mkdirSync(lawDir(), { recursive: true });
  // The court code comes from config, not a literal. Hardcoding "vps" produced
  // `law/2026-vps-6.md` holding `[2026] VJS 6` — the law's own filename disagreeing
  // with the law inside it.
  fs.writeFileSync(path.join(lawDir(), `${entry.year}-${loadConfig().citationCourtCode.toLowerCase()}-${entry.ordinal}.md`),
    `# ${citeOf(entry)} — ${entry.title}\n\n${entry.summary}\n\n` +
    "```json\n" + JSON.stringify(entry, null, 2) + "\n```\n");
  fs.mkdirSync(recordDir(), { recursive: true });
  const n = nextRecordNumber();
  fs.writeFileSync(path.join(recordDir(), `${n}.md`),
    `# Record ${n}\n\n${citeOf(entry)} enacted: ${entry.title}.\n`);
}
