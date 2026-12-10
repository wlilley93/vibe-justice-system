// §21.7: the meta-gate — Facts extraction (trusted, dumb) + gate evaluation.
import fs from "node:fs";
import path from "node:path";
import { execa } from "execa";
import { readBook, citeOf, leanStr, renderBook, renderExamples, type BookEntry } from "./book.js";
import { leanAvailable } from "../lean/runner.js";
import { leanDir, leanFile, root } from "../paths.js";

export interface Facts { pathsChanged: string[]; recordsAdded: number }
export interface GateVerdict { allow: boolean; cites: { citation: string; title: string; summary: string }[]; via: "lean" | "ts-mirror" }

/**
 * Parse `git diff --cached --name-status -z`.
 *
 * -z is not a detail. Without it git C-quotes any path outside the portable character
 * set -- `"lean/Vjs/caf\303\251.lean"`, quotes included -- and the kernel's prefix
 * scopes stop matching a string that now begins with a quote. Protection disappears
 * silently and permissively. -z emits raw bytes, NUL-separated, never quoted.
 *
 * Renames and copies carry THREE fields (status, source, destination) where everything
 * else carries two. Both paths are reported: a file moved OUT of a protected scope is a
 * change to that scope, and reporting only the destination is how a protected file walks
 * out of its protection unnoticed (record/0034, one level lower).
 *
 * Pure and exported so it can be tested on captured git output as well as through git.
 */
export function parseNameStatusZ(out: string): Facts {
  const f = out.split("\0");
  const pathsChanged: string[] = [];
  let recordsAdded = 0;
  let i = 0;
  while (i < f.length) {
    const status = f[i++];
    if (!status) continue;               // trailing NUL, or a blank from an empty diff
    if (status[0] === "R" || status[0] === "C") {
      const src = f[i++], dst = f[i++];
      if (src) pathsChanged.push(src);
      if (dst) pathsChanged.push(dst);
    } else {
      const p = f[i++];
      if (!p) continue;
      pathsChanged.push(p);
      // Only a genuine addition counts. A rename into record/ is deliberately not counted:
      // that errs toward denying a legitimate change, which is the safe direction.
      if (status[0] === "A" && p.startsWith("record/")) recordsAdded++;
    }
  }
  return { pathsChanged, recordsAdded };
}

/**
 * Ask git what changed, and refuse to guess when it will not say.
 *
 * This used to pass `reject: false` and parse whatever came back. When git failed -- not a
 * repository, a corrupt index, a bad revision -- stdout was empty, the facts were "nothing
 * changed", and the gate ALLOWED. An extractor that cannot see the change has not seen an
 * empty change.
 */
async function gitFacts(args: string[], what: string): Promise<Facts> {
  const r = await execa("git", ["diff", "--name-status", "-z", ...args], { reject: false, cwd: root() });
  if (r.exitCode !== 0) {
    throw Object.assign(new Error(
      `git could not report ${what}, so this change cannot be judged.\n` +
      "  The gate fails closed: an unjudged change is not an allowed change.\n" +
      String(r.stderr ?? r.shortMessage ?? "").split("\n").filter(Boolean).slice(0, 3).map(l => "  " + l).join("\n")
    ), { code: 1 });
  }
  return parseNameStatusZ(r.stdout);
}

export function stagedFacts(): Promise<Facts> {
  // cwd is the repo, not the caller's: the pre-commit hook runs from the git root but
  // `vjs gate` may be invoked from anywhere once --root exists.
  return gitFacts(["--cached"], "the staged change");
}

/** Facts for everything between two commits, e.g. what a push or a pull request adds. */
export function rangeFacts(base: string, head: string): Promise<Facts> {
  // `--` ends the revisions, so neither argument can be read as an option or a path.
  if (base.startsWith("-") || head.startsWith("-")) throw new Error(`not a revision: ${base}..${head}`);
  return gitFacts([base, head, "--"], `the change from ${base} to ${head}`);
}

/** The ledger as git holds it at `spec` (`<rev>` or the empty string for the index), or
 *  null when there is no ledger there yet. Any other git failure is thrown, not guessed. */
async function ledgerAt(spec: string): Promise<unknown[] | null> {
  const obj = `${spec}:./.justice/book.json`;
  const has = await execa("git", ["cat-file", "-e", obj], { reject: false, cwd: root() });
  if (has.exitCode !== 0) return null;
  const r = await execa("git", ["show", obj], { reject: false, cwd: root() });
  if (r.exitCode !== 0) throw Object.assign(new Error(`git could not read the ledger at ${spec || "the index"}`), { code: 1 });
  return JSON.parse(String(r.stdout));
}

const canonical = (v: unknown): string =>
  Array.isArray(v) ? "[" + v.map(canonical).join(",") + "]"
  : v && typeof v === "object"
    ? "{" + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ":" + canonical((v as any)[k])).join(",") + "}"
    : JSON.stringify(v);

/**
 * Charter Art. 5 across commits: the book only grows.
 *
 * `Lawful` is a property of ONE book. Nothing in the kernel relates a book to the book
 * before it, so a commit that simply deleted a statute left a shorter book that was every
 * bit as lawful, and the gate -- which judges by the book in the tree -- no longer knew the
 * statute had existed. This is the missing half: the ledger after a change must be the
 * ledger before it with zero or more instruments added on top. Law still changes, but only
 * by enacting a superseding instrument, which the kernel rank-checks and entrenchment
 * forbids, and which is visible in the diff.
 *
 * Returns null when the book extends its predecessor, otherwise why it does not.
 */
export async function ledgerRegression(baseSpec: string, headSpec: string): Promise<string | null> {
  const base = await ledgerAt(baseSpec);
  if (!base) return null;                       // no book before: nothing to preserve yet
  const head = await ledgerAt(headSpec);
  if (!head) return "the ledger .justice/book.json was removed";
  if (head.length < base.length) return `the ledger lost ${base.length - head.length} instrument(s)`;
  const tail = head.slice(head.length - base.length);   // newest first, so the old book is the tail
  for (let i = 0; i < base.length; i++) {
    if (canonical(tail[i]) !== canonical(base[i])) {
      const e = base[i] as { year?: number; ordinal?: number };
      return `an instrument already in the book was altered or reordered ([${e.year}] ${e.ordinal})`;
    }
  }
  return null;
}

/**
 * The law that judges a commit is the law in that commit.
 *
 * `gate --staged` reads its facts from the index and compiles the book in the working tree.
 * So an enactment made and not staged -- or a hand edit to the ledger -- judged a commit it
 * was not part of: drop a statute from the working ledger, regenerate, stage only the file
 * that statute protected, and the hook allowed it. CI, on a clean checkout, would not.
 *
 * A ruling filed and not yet staged is ordinary, and harmless: an instrument whose rule is
 * `free`, superseding nothing but `free` instruments, cannot change any verdict (it never
 * bites, and what it retires never did). Anything else has to be staged before it judges.
 *
 * Returns null when the working book may judge the staged change, otherwise why it may not.
 */
export async function unstagedLaw(): Promise<string | null> {
  const working = readBook();
  const staged = ((await ledgerAt("")) ?? []) as BookEntry[];
  const fix = "Stage .justice/book.json and the generated Lean with it, or restore them.";
  if (working.length < staged.length)
    return `the ledger in the working tree is missing ${staged.length - working.length} instrument(s) that are staged. ${fix}`;
  const extra = working.slice(0, working.length - staged.length);       // newest first
  if (canonical(working.slice(extra.length)) !== canonical(staged))
    return `the ledger in the working tree alters instruments that are staged. ${fix}`;
  const same = (a: { year: number; ordinal: number }, b: { year: number; ordinal: number }) =>
    a.year === b.year && a.ordinal === b.ordinal;
  for (const e of extra) {
    const target = e.supersedes ? working.find(x => same(x, e.supersedes!)) : null;
    if (e.rule.type !== "free" || (e.supersedes && target?.rule.type !== "free"))
      return `${citeOf(e)} is in the working tree but not staged, and it can change the verdict. ${fix}`;
  }
  return null;
}

/** Is there a commit to compare the staged book against? False only before the first commit. */
export async function hasHead(): Promise<boolean> {
  return (await execa("git", ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { reject: false, cwd: root() })).exitCode === 0;
}

export type KernelAnswer = { allow: true } | { allow: false; cites: { year: number; ordinal: number }[] };

/**
 * Read the kernel's printed verdict. Strict on purpose: the whole of stdout must be one
 * verdict and the process must have exited 0. The previous check was `out.includes(
 * "Vps.Verdict.allow")` over stdout AND stderr, which would have read an allow out of any
 * diagnostic that happened to quote the words. Anything else returns null, and the caller
 * reports a failed evaluation rather than a decision.
 */
export function parseVerdict(exitCode: number | undefined, stdout: string): KernelAnswer | null {
  if (exitCode !== 0) return null;
  const out = stdout.trim();
  if (out === "Vps.Verdict.allow") return { allow: true };
  const m = out.match(/^Vps\.Verdict\.deny \[([\s\S]*)\]$/);
  if (!m) return null;
  const body = m[1].trim();
  const cites = [...body.matchAll(/\{\s*year\s*:=\s*(\d+),\s*ordinal\s*:=\s*(\d+)\s*\}/g)]
    .map(c => ({ year: Number(c[1]), ordinal: Number(c[2]) }));
  // Every character of the list must be accounted for by a citation.
  const rebuilt = body.replace(/\{\s*year\s*:=\s*\d+,\s*ordinal\s*:=\s*\d+\s*\}/g, "").replace(/[\s,]/g, "");
  if (!cites.length || rebuilt !== "") return null;
  return { allow: false, cites };
}

// There is deliberately NO TypeScript mirror of the gate here any more.
//
// `evalGateTs` reimplemented `Vps.decideVerdict` by hand and ruled whenever Lean was absent,
// with nothing proving the two agreed. ASSESSMENT.md names that exact object as the disease
// it refused: "a separate formal model must be kept in correspondence with the implementation
// — which is precisely a new watcher watching a watcher." It was also fail-OPEN dressed as a
// fallback: an unproved copy quietly deciding constitutional questions.
//
// Without Lean the gate now fails CLOSED (LEARNINGS #17). A jurisdiction whose kernel cannot
// be consulted has not allowed the change; it has failed to judge it, and those differ.

/** Why the generated Lean is not what the ledger renders, or null if it is. */
export function bookDrift(entries = readBook()): string | null {
  const want: [string, string][] = [["Vjs/Book.lean", renderBook(entries)], ["Vjs/Examples.lean", renderExamples(entries)]];
  for (const [rel, text] of want) {
    const p = leanFile(rel);
    if (!fs.existsSync(p)) return `lean/${rel} is missing`;
    if (fs.readFileSync(p, "utf8") !== text) return `lean/${rel} is not what .justice/book.json renders`;
  }
  return null;
}

/**
 * Make sure the book about to judge is the book in force.
 *
 * Two ways it was not. The eval imports the COMPILED book, and `lake env lean` does not
 * rebuild: after a pull that brought new law, or any edit to Book.lean, the gate went on
 * applying whatever had last been built (measured 2026-12-10: a statute deleted from the
 * source still denied). And nothing compared the generated Lean to the ledger, so a hand
 * edit or an interrupted enactment could leave the gate judging by a book that is not the
 * book of record. Both now stop the gate rather than colour its verdict.
 */
async function bookInForce(entries: ReturnType<typeof readBook>): Promise<void> {
  const drift = bookDrift(entries);
  if (drift) {
    throw Object.assign(new Error(
      `the compiled book is not the book of record: ${drift}.\n` +
      "  The gate will not judge by it. Law changes by enactment; if an enactment was\n" +
      "  interrupted, restore lean/Vjs/ from git and enact again."
    ), { code: 1 });
  }
  const b = await execa("lake", ["build", "Vjs"], { cwd: leanDir(), timeout: 120000, reject: false });
  if (b.exitCode !== 0) {
    throw Object.assign(new Error(
      "the statute book does not build, so there is no book to judge by.\n" +
      (String(b.stdout) + "\n" + String(b.stderr)).split("\n").filter(l => /error/.test(l)).slice(0, 6).map(l => "  " + l).join("\n")
    ), { code: 4 });
  }
}

export async function evaluateGate(f: Facts): Promise<GateVerdict> {
  const entries = readBook();
  if (await leanAvailable()) {
    await bookInForce(entries);
    const src = `import Vjs.Book\n#eval Vjs.gate { pathsChanged := [${f.pathsChanged.map(leanStr).join(", ")}], recordsAdded := ${f.recordsAdded} }\n`;
    // One file per process: two gates evaluating at once must not read each other's facts.
    const rel = path.join("Vjs", `GateEval-${process.pid}.lean`);
    let r;
    try {
      fs.writeFileSync(leanFile(rel), src);
      r = await execa("lake", ["env", "lean", rel], { cwd: leanDir(), timeout: 120000, reject: false });
    } finally {
      fs.rmSync(leanFile(rel), { force: true });
    }
    const answer = parseVerdict(r.exitCode, String(r.stdout));
    if (answer?.allow) return { allow: true, cites: [], via: "lean" };
    const cited = answer ? entries.filter(e => answer.cites.some(c => c.year === e.year && c.ordinal === e.ordinal)) : [];
    // A denial that names no instrument is not a denial -- `every_deny_names_its_law` is a
    // theorem, so if we got here with nothing cited the eval itself broke and we are about
    // to report breakage as law. Fail as an internal error (exit 1), loudly, rather than
    // let a compile failure wear the costume of a constitutional refusal. The same goes for
    // a citation the ledger does not hold: the compiled book and the ledger disagree.
    if (!answer || cited.length !== answer.cites.length) {
      throw Object.assign(new Error(
        `gate evaluation produced no verdict — the kernel eval failed rather than denying.\n` +
        (String(r.stdout) + "\n" + String(r.stderr)).split("\n").filter(Boolean).slice(0, 6).map(l => "  " + l).join("\n")
      ), { code: 1 });
    }
    return { allow: false, cites: cited.map(e => ({ citation: citeOf(e), title: e.title, summary: e.summary })), via: "lean" };
  }
  throw Object.assign(new Error(
    "the kernel is unavailable, so this change cannot be judged.\n" +
    "  The gate fails closed: an unjudged change is not an allowed change.\n" +
    "  Install the pinned toolchain (elan; see lean/lean-toolchain) and retry."
  ), { code: 4 });
}
