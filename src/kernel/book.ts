import { assertRecordReadable } from '../court/transaction.js';
// §21.3: .justice/book.json ledger -> generated Book.lean + Examples.lean.
// Regenerate-don't-patch; unfalsifiable law refused in TS before Lean is consulted.
import fs from "node:fs";
import path from "node:path";
import { justice, R } from "../paths.js";
import crypto from "node:crypto";

/** The sha256 of this jurisdiction's signed genesis text. Computed, never typed: a digest
 *  that can drift from the text it pins is not a pin. Falls back to the placeholder until
 *  law/genesis.md exists, so a fresh repo still builds. */
export function genesisDigest(): string {
  const p = R("law", "genesis.md");
  if (!fs.existsSync(p)) return "sha256:GENESIS-PLACEHOLDER-PIN-ME";
  return "sha256:" + crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

export interface Vec { pathsChanged: string[]; recordsAdded: number }
export interface BookEntry {
  year: number; ordinal: number; slug: string;
  kind: "charter" | "statute" | "ruling" | "note";
  rule: { type: "pathForbidden" | "recordRequired"; scope: string } | { type: "free" };
  entrenched: boolean;
  /** Historical entries recorded "no supersession" as null; the renderer maps
   * that to the empty list so existing digests and pins stay byte-identical. */
  supersedes: { year: number; ordinal: number }[] | null;
  authority: { type: "sovereign" } | { type: "derived"; parent: { year: number; ordinal: number } };
  title: string; summary: string;
  vectors?: { deny: Vec; allow: Vec };
}

// Function, not a module-level const: a const here is evaluated at import time, before
// any --root is resolved, and captures the wrong directory.
export const LEDGER = () => justice("book.json");

export function readBook(): BookEntry[] {
  assertRecordReadable();
  return JSON.parse(fs.readFileSync(LEDGER(), "utf8"));
}
export function writeBook(entries: BookEntry[]): void {
  fs.writeFileSync(LEDGER(), JSON.stringify(entries, null, 2));
}
export const citeOf = (e: { year: number; ordinal: number }) => `[${e.year}] VJS ${e.ordinal}`;

/**
 * A Lean string literal. NOT JSON.stringify: JSON escapes a backspace and a form feed as
 * `\b` and `\f`, which Lean rejects, so a path holding either could not be judged at all.
 * Lean reads `\\ \" \n \t \r \xHH`; everything else goes through as itself, which is also
 * what JSON.stringify did for every string already in the book.
 */
export function leanStr(s: string): string {
  let out = '"';
  for (const c of s) {
    const n = c.codePointAt(0)!;
    if (c === "\\") out += "\\\\";
    else if (c === '"') out += '\\"';
    else if (c === "\n") out += "\\n";
    else if (c === "\t") out += "\\t";
    else if (c === "\r") out += "\\r";
    else if (n < 0x20 || n === 0x7f) out += "\\x" + n.toString(16).padStart(2, "0");
    else out += c;
  }
  return out + '"';
}
const q = leanStr;

/**
 * Text that is about to sit inside a Lean comment.
 *
 * Titles and summaries are rendered into `/-- … -/` doc comments. A ruling's title is built
 * from its question key, which the asker chooses, and a statute's title comes from the file
 * handed to `law enact`. Unsanitised, a `-/` in either closed the comment and the rest was
 * compiled as Lean (record/0204: a key filed as [2026] VJS 32 put its own declaration into
 * the book). Block comments nest, so `/-` is neutralised too, and newlines are flattened
 * because the example vectors carry the title in a line comment.
 */
export const leanComment = (s: string) =>
  s.replace(/-\//g, "-∕").replace(/\/-/g, "∕-").replace(/[\r\n]+/g, " ");

/**
 * Refuse to write into Lean anything that is not plainly an instrument.
 *
 * Every field below lands in a code position of the generated book: a citation number, a
 * constructor name, an identifier. The ledger is JSON on disk, so each is checked here, at
 * the sink, rather than trusted because the paths that normally write the ledger are careful.
 *
 * It also holds the one rule about authority this court can state without the kernel:
 * only the genesis charter is sovereign. The kernel accepts `.sovereign digest` from any
 * instrument that quotes the digest, and the digest is public, so a ledger entry could
 * otherwise declare itself sovereign and be compiled as lawful.
 */
function assertRenderable(e: BookEntry): void {
  const nat = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
  const cite = (c: any) => !!c && nat(c.year) && nat(c.ordinal);
  const vec = (v: any) => !!v && Array.isArray(v.pathsChanged) && v.pathsChanged.every((p: unknown) => typeof p === "string") && nat(v.recordsAdded);
  const genesis = e.kind === "charter" && e.ordinal === 1;
  const r: any = e.rule, a: any = e.authority;
  const ok = nat(e.year) && nat(e.ordinal)
    && typeof e.slug === "string" && /^[A-Za-z][A-Za-z0-9]*$/.test(e.slug)
    && ["charter", "statute", "ruling", "note"].includes(e.kind)
    && typeof e.entrenched === "boolean"
    && typeof e.title === "string" && typeof e.summary === "string"
    && !!r && (r.type === "free" || ((r.type === "pathForbidden" || r.type === "recordRequired") && typeof r.scope === "string"))
    && (e.supersedes == null || (Array.isArray(e.supersedes) && e.supersedes.every(cite)))
    && !!a && (a.type === "sovereign" || (a.type === "derived" && cite(a.parent)))
    && (e.vectors === undefined || (vec(e.vectors.deny) && vec(e.vectors.allow)));
  if (!ok) throw new Error(`the ledger entry [${String(e.year)}] ${String(e.ordinal)} is not an instrument: it will not be written into Lean`);
  if (a.type === "sovereign" && !genesis)
    throw new Error(`${citeOf(e)} claims sovereign authority: only the genesis charter is sovereign`);
}

function ruleToLean(r: BookEntry["rule"]): string {
  if (r.type === "free") return ".free";
  if (r.type === "pathForbidden") return `.pathForbidden ${q(r.scope)}`;
  return `.recordRequired ${q(r.scope)}`;
}
function authorityToLean(a: BookEntry["authority"]): string {
  return a.type === "sovereign" ? ".sovereign digest" : `.derived ⟨${a.parent.year}, ${a.parent.ordinal}⟩`;
}
function supersedesToLean(s: BookEntry["supersedes"]): string {
  return `[${(s ?? []).map(c => `⟨${c.year}, ${c.ordinal}⟩`).join(", ")}]`;
}

export function renderBook(entries: BookEntry[]): string {
  // entries newest first; genesis (ordinal 1, charter) is vendored in Genesis.lean and
  // appears in the ledger for completeness — it renders as the list tail, not a def.
  entries.forEach(assertRenderable);
  const nonGenesis = entries.filter(e => !(e.kind === "charter" && e.ordinal === 1));
  const L: string[] = [];
  L.push("/-");
  L.push("GENERATED from .justice/book.json by src/kernel/book.ts — do not edit (CLAUDE.md 5e).");
  L.push("The build is the enactment (§21.5): if book_lawful fails to compile, the enactment");
  L.push("never happened.");
  L.push("-/");
  L.push("import Vps.Legitimacy");
  L.push("import Vps.Proofs");
  L.push("");
  L.push("namespace Vjs");
  L.push("open Vps");
  L.push("");
  for (const e of [...nonGenesis].reverse()) { // oldest first for readable defs
    L.push(`/-- ${citeOf(e)} — ${leanComment(e.title)}. ${leanComment(e.summary)} -/`);
    L.push(`def ${e.slug} : Instrument :=`);
    L.push(`  { cite := ⟨${e.year}, ${e.ordinal}⟩`);
    L.push(`  , kind := .${e.kind}`);
    L.push(`  , rule := ${ruleToLean(e.rule)}`);
    L.push(`  , entrenched := ${e.entrenched}`);
    L.push(`  , supersedes := ${supersedesToLean(e.supersedes)}`);
    L.push(`  , authority := ${authorityToLean(e.authority)} }`);
    L.push("");
  }
  L.push("/-- **This jurisdiction's sovereign digest** -- the sha256 of law/genesis.md.");
  L.push("    The engine is a pinned dependency and contributes no digest of its own; this is");
  L.push("    the only thing this repository adds to legitimacy. Changing it is an Article 10");
  L.push("    amendment, which forces every proof below to be re-established. -/");
  L.push(`def digest : String := ${JSON.stringify(genesisDigest())}`);
  L.push("");
  L.push("/-- The book, newest first. -/");
  L.push("def theBook : List Instrument :=");
  L.push("  [" + [...nonGenesis.map(e => e.slug), "genesisInstrument digest"].join(", ") + "]");
  L.push("");
  L.push("/-- The book's legitimacy is a compile-time theorem (§21.5). -/");
  L.push("theorem book_lawful : Lawful digest theBook :=");
  let term = "Lawful.genesis";
  for (let i = 0; i < nonGenesis.length; i++)
    term = `(Lawful.enact ${term} (by decide) (by decide))`;
  L.push("  " + term.replace(/^\(|\)$/g, "").trim());
  L.push("");
  // "It compiled, so it is lawful" holds only if the proof used no axiom. A `sorry` compiles
  // with a warning, `lake build` still exits 0 and `leanchecker` replays it (record/0204),
  // so without this guard a book whose proof had been hollowed out would be enacted. With
  // it, any axiom at all in `book_lawful` fails the build.
  L.push("/-- info: 'Vjs.book_lawful' does not depend on any axioms -/");
  L.push("#guard_msgs in");
  L.push("#print axioms book_lawful");
  L.push("");
  L.push("/-- The gate as deployed: the compiled book applied to facts. -/");
  L.push("def gate (f : Facts) : Verdict :=");
  L.push("  decideVerdict theBook f");
  L.push("");
  L.push("end Vjs");
  L.push("");
  return L.join("\n");
}

export function renderExamples(entries: BookEntry[]): string {
  const L: string[] = [];
  L.push("/-");
  L.push("GENERATED example vectors (Art. 8): every operative rule demonstrates one world");
  L.push("it denies and one it allows. native_decide: String.isPrefixOf does not");
  L.push("kernel-reduce (PROVENANCE); the compiler joins the trusted base for these");
  L.push("vectors only (§21.9).");
  L.push("-/");
  L.push("import Vjs.Book");
  L.push("");
  L.push("namespace Vjs");
  L.push("open Vps");
  L.push("");
  entries.forEach(assertRenderable);
  for (const e of entries) {
    if (e.rule.type === "free") continue;
    if (!e.vectors) throw new Error(`unfalsifiable law refused: ${citeOf(e)} (${e.slug}) has an operative rule but no vectors (Art. 8)`);
    const fmt = (v: Vec) =>
      `{ pathsChanged := [${v.pathsChanged.map(q).join(", ")}], recordsAdded := ${v.recordsAdded} }`;
    L.push(`-- ${citeOf(e)} (${leanComment(e.title)}): deny vector`);
    L.push(`example : gate ${fmt(e.vectors.deny)}`);
    L.push(`    = .deny [${e.slug}.cite] := by native_decide`);
    L.push("");
    L.push(`-- ${citeOf(e)}: allow vector`);
    L.push(`example : gate ${fmt(e.vectors.allow)}`);
    L.push(`    = .allow := by native_decide`);
    L.push("");
  }
  L.push("end Vjs");
  L.push("");
  return L.join("\n");
}

export function nextOrdinal(entries: BookEntry[]): number {
  return entries.reduce((a, e) => Math.max(a, e.ordinal), 0) + 1;
}
