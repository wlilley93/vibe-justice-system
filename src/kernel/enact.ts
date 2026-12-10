// §21.5: enactment protocol — snapshot -> regen -> build -> keep/rollback.
import fs from "node:fs";
import path from "node:path";
import { execa } from "execa";
import { readBook, writeBook, renderBook, renderExamples, citeOf, type BookEntry, LEDGER } from "./book.js";
import { leanAvailable, leanEnvironment } from "../lean/runner.js";
import { loadConfig } from "../llm/provider.js";
import { leanDir, leanFile, recordDir, lawDir } from "../paths.js";
import { filingTransaction } from '../court/transaction.js';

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
  // No provisional success. Also catches thrown process timeouts, which previously
  // left the proposed book on disk without running the rollback branch.
  if (!(await leanAvailable())) return {ok:false,citation: citeOf(entry),diagnostics:'Lean is unavailable; enactment remains pending'};
  try {
    return await filingTransaction(async () => {
      const result = await performEnact(entry);
      if (!result.ok) throw new Error(result.diagnostics || 'Lean verification failed');
      return result;
    });
  } catch(error) { return {ok:false,citation:citeOf(entry),diagnostics:error instanceof Error?error.message:'Enactment failed'}; }
}

async function performEnact(entry: BookEntry): Promise<EnactResult> {
  const before = readBook();
  // TS pre-checks (a courtesy; the kernel is the authority)
  if (before.some(e => e.slug === entry.slug)) throw new Error(`slug not fresh: ${entry.slug}`);
  if (before.some(e => e.year === entry.year && e.ordinal === entry.ordinal))
    throw new Error(`citation not fresh: ${citeOf(entry)}`);
  if (entry.rule.type !== "free" && !entry.vectors)
    throw new Error(`unfalsifiable law refused: ${citeOf(entry)} needs deny+allow vectors (Art. 8)`);

  const snapshot = fs.readFileSync(LEDGER(), "utf8");
  const bookPrev = fs.existsSync(BOOK_LEAN()) ? fs.readFileSync(BOOK_LEAN(), "utf8") : null;
  const exPrev = fs.existsSync(EXAMPLES_LEAN()) ? fs.readFileSync(EXAMPLES_LEAN(), "utf8") : null;

  const after = [entry, ...before];
  writeBook(after);
  fs.writeFileSync(BOOK_LEAN(), renderBook(after));
  fs.writeFileSync(EXAMPLES_LEAN(), renderExamples(after));

  const r = await execa("lake", ["build", "Vjs"], { cwd: leanDir(), env:leanEnvironment(), extendEnv:false, timeout: 120000, reject: false });
  if (r.exitCode === 0) {
    writeSideEffects(entry);
    return { ok: true, citation: citeOf(entry) };
  }
  // rollback: the enactment never happened
  fs.writeFileSync(LEDGER(), snapshot);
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
