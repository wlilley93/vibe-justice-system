// The court against the real kernel: enactment, the gate, appeals.
//
// Everything else in test/ runs without Lean, which is why it could all be green while a
// false example vector built, a superseded statute could not be repealed, and a question
// key rewrote the statute book's proofs. These run the real `lake build` in a throwaway
// jurisdiction. They skip where there is no toolchain; CI installs it before the tests.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setRoot } from "../src/paths.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(repo, "node_modules", "tsx", "dist", "cli.mjs");
const haveLean = (() => { try { execFileSync("lake", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();

let jur: string;
let fixtures: string;
const J = (...p: string[]) => path.join(jur, ...p);
const ledger = () => fs.readFileSync(J(".justice", "book.json"), "utf8");
const git = (...a: string[]) => execFileSync("git", a, { cwd: jur, stdio: ["ignore", "pipe", "pipe"] }).toString();
const derived = { type: "derived", parent: { year: 2026, ordinal: 1 } } as const;

/** Run the CLI against the throwaway jurisdiction with the mock bench. */
function vjs(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise(resolve => execFile(process.execPath, [tsx, path.join(repo, "src", "cli.ts"), "--root", jur, ...args],
    { env: { ...process.env, VJS_MOCK_LLM: "1", VJS_FIXTURES: fixtures }, cwd: repo },
    (err, stdout, stderr) => resolve({ code: err ? Number((err as any).code) : 0, stdout, stderr })));
}
const fixture = (name: string, text: string) =>
  fs.writeFileSync(path.join(fixtures, "llm", `${name}.json`), JSON.stringify({ text }));

beforeAll(() => {
  if (!haveLean) return;
  jur = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-kernel-"));
  fixtures = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-fixtures-"));
  fs.mkdirSync(path.join(fixtures, "llm"));
  for (const f of ["vjs.config.json", ".justice", "law", "record", "lean", "prompts"])
    fs.cpSync(path.join(repo, f), J(f), { recursive: true });
  fs.writeFileSync(J(".gitignore"), "lean/.lake/\n.court/\n.court-lock/\n");
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "the book as it stands");
  setRoot(jur);
}, 120_000);
afterAll(() => {
  if (!haveLean) return;
  fs.rmSync(jur, { recursive: true, force: true });
  fs.rmSync(fixtures, { recursive: true, force: true });
});

describe.skipIf(!haveLean)("enactment against the kernel", () => {
  const next = async () => (await import("../src/kernel/book.js")).nextOrdinal(JSON.parse(ledger()));
  const enact = async (e: object) => {
    const n = await next();
    return (await import("../src/kernel/enact.js")).enact(
      { year: 2026, ordinal: n, slug: `t2026N${n}`, entrenched: false, authority: derived, title: "T", summary: "S", ...e } as any);
  };

  it("enacts an ordinary ruling", async () => {
    const before = JSON.parse(ledger()).length;
    expect((await enact({ kind: "ruling", rule: { type: "free" }, supersedes: null })).ok).toBe(true);
    expect(JSON.parse(ledger()).length).toBe(before + 1);
  }, 120_000);

  it("refuses a statute whose deny vector is false, and leaves the ledger untouched", async () => {
    const before = ledger();
    const r = await enact({ kind: "statute", rule: { type: "pathForbidden", scope: "secrets/" }, supersedes: null,
      vectors: { deny: { pathsChanged: ["README.md"], recordsAdded: 0 }, allow: { pathsChanged: ["README.md"], recordsAdded: 0 } } });
    expect(r.ok).toBe(false);
    expect(ledger()).toBe(before);
  }, 120_000);

  it("refuses to repeal entrenched law, and leaves the ledger untouched", async () => {
    const before = ledger();
    const r = await enact({ kind: "statute", rule: { type: "free" }, supersedes: { year: 2026, ordinal: 2 } });
    expect(r.ok).toBe(false);
    expect(ledger()).toBe(before);
  }, 120_000);

  it("enacts a hostile title as inert text, with the proof still free of axioms", async () => {
    const r = await enact({ kind: "ruling", rule: { type: "free" }, supersedes: null,
      title: "Ruling on k -/ macro_rules | `(tactic| decide) => `(tactic| sorry) /- " });
    // ok means the build passed, and the build includes the guard that fails on any axiom.
    expect(r.ok).toBe(true);
  }, 120_000);

  it("does not build a book whose proof has been hollowed out", async () => {
    const p = J("lean", "Vjs", "Book.lean");
    const good = fs.readFileSync(p, "utf8");
    try {
      fs.writeFileSync(p, good.replace("(by decide)", "(by sorry)"));
      expect(() => execFileSync("lake", ["build", "Vjs"], { cwd: J("lean"), stdio: "pipe" })).toThrow();
    } finally { fs.writeFileSync(p, good); }
  }, 120_000);
});

describe.skipIf(!haveLean)("the gate against the kernel", () => {
  const judge = async (paths: string[], recordsAdded = 0) =>
    (await import("../src/kernel/gate.js")).evaluateGate({ pathsChanged: paths, recordsAdded });

  it("denies what the book forbids and names the instrument", async () => {
    const v = await judge(["gate/pre-commit"], 1);
    expect(v.allow).toBe(false);
    expect(v.cites.map(c => c.citation)).toEqual(["[2026] VJS 5"]);
    expect((await judge(["README.md"])).allow).toBe(true);
    expect((await judge(["law/x.md"])).allow).toBe(false);
    expect((await judge(["law/x.md", "record/9999.md"], 1)).allow).toBe(true);
  }, 120_000);

  it("judges paths that used to break the evaluation", async () => {
    expect((await judge(["notes/a\fb", 'x"y\\z', "café/日本.md"])).allow).toBe(true);
    expect((await judge(['gate/"quoted"\f'])).allow).toBe(false);
  }, 120_000);

  it("will not judge by generated Lean that is not what the ledger renders", async () => {
    const p = J("lean", "Vjs", "Book.lean");
    const good = fs.readFileSync(p, "utf8");
    try {
      // A statute quietly dropped from the compiled book: it still compiles, and it is lawful.
      fs.writeFileSync(p, good.replace("actGateIntegrity, ", ""));
      await expect(judge(["gate/pre-commit"], 1)).rejects.toMatchObject({ code: 1, message: expect.stringContaining("not the book of record") });
    } finally { fs.writeFileSync(p, good); }
  }, 120_000);

  it("holds the ledger to append-only between commits", async () => {
    const { ledgerRegression } = await import("../src/kernel/gate.js");
    const add = () => git("add", "-A");
    add();
    expect(await ledgerRegression("HEAD", "")).toBeNull();           // grown by the enactments above
    const grown = ledger();
    const book = JSON.parse(grown);
    try {
      fs.writeFileSync(J(".justice", "book.json"), JSON.stringify(book.filter((e: any) => e.ordinal !== 5), null, 2)); add();
      expect(await ledgerRegression("HEAD", "")).toMatch(/altered or reordered|lost/);
      fs.writeFileSync(J(".justice", "book.json"), JSON.stringify(book.map((e: any) => e.ordinal === 5 ? { ...e, rule: { type: "free" } } : e), null, 2)); add();
      expect(await ledgerRegression("HEAD", "")).toMatch(/altered or reordered \(\[2026\] 5\)/);
    } finally { fs.writeFileSync(J(".justice", "book.json"), grown); add(); }
    const staged = await vjs("gate", "--staged");
    expect(staged.code).toBe(0);
  }, 120_000);

  it("will not judge a commit by law the commit does not carry", async () => {
    const { renderBook, renderExamples } = await import("../src/kernel/book.js");
    git("add", "-A");
    const grown = ledger();
    const lean = ["Book.lean", "Examples.lean"].map(f => J("lean", "Vjs", f));
    const kept = lean.map(f => fs.readFileSync(f, "utf8"));
    try {
      // The statute protecting gate/ leaves the working book, consistently regenerated, and
      // is not staged. Only the file it protected is.
      const weakened = JSON.parse(grown).filter((e: any) => e.ordinal !== 5);
      fs.writeFileSync(J(".justice", "book.json"), JSON.stringify(weakened, null, 2));
      fs.writeFileSync(lean[0], renderBook(weakened));
      fs.writeFileSync(lean[1], renderExamples(weakened));
      fs.mkdirSync(J("gate"), { recursive: true });
      fs.writeFileSync(J("gate", "pre-commit"), "exit 0\n");
      git("add", "gate/pre-commit");
      const r = await vjs("gate", "--staged");
      expect(r.code).toBe(1);                                // it used to be 0: ALLOW
      expect(r.stderr).toContain("law it does not carry");
    } finally {
      fs.writeFileSync(J(".justice", "book.json"), grown);
      lean.forEach((f, i) => fs.writeFileSync(f, kept[i]));
      git("rm", "-q", "--cached", "gate/pre-commit");
      fs.rmSync(J("gate"), { recursive: true, force: true });
    }
    // The same staged file judged by the book of record is denied by the statute itself.
    fs.mkdirSync(J("gate"), { recursive: true });
    fs.writeFileSync(J("gate", "pre-commit"), "exit 0\n");
    git("add", "gate/pre-commit");
    try {
      const r = await vjs("gate", "--staged");
      expect(r.code).toBe(6);
      expect(r.stderr).toContain("[2026] VJS 5");
    } finally { git("rm", "-q", "--cached", "gate/pre-commit"); fs.rmSync(J("gate"), { recursive: true, force: true }); }
  }, 240_000);

  it("denies a staged commit that removes law, citing Charter Art. 5", async () => {
    const grown = ledger();
    try {
      // Drop a statute that is in the last commit, not one of the uncommitted enactments above.
      fs.writeFileSync(J(".justice", "book.json"), JSON.stringify(JSON.parse(grown).filter((e: any) => e.ordinal !== 4), null, 2));
      git("add", "-A");
      const r = await vjs("gate", "--staged");
      expect(r.code).toBe(6);
      expect(r.stderr).toContain("Charter Art. 5");
    } finally { fs.writeFileSync(J(".justice", "book.json"), grown); git("add", "-A"); }
  }, 120_000);
});

describe.skipIf(!haveLean)("an appeal", () => {
  it("overturns once, reports in a parseable envelope, and cannot be run twice on the same ruling", async () => {
    fixture("judge-first-instance.k-ap.adhoc", JSON.stringify({ ruling: "ORIGINAL", reasoning: "r", lawApplied: [] }));
    for (const p of ["textualist", "purposivist", "pragmatist"]) fixture(`judge-appeal.${p}.adhoc`, `opinion of ${p}`);
    fixture("judge-appeal.synthesis.adhoc", JSON.stringify({ upheld: false, ruling: "REPLACED", reasoning: "r" }));

    const filed = JSON.parse((await vjs("--json", "rule", "k:ap", "--question", "Q", "--facts", "F")).stdout);
    const original: string = filed.result.ruling.citation;

    const first = await vjs("--json", "appeal", original, "--grounds", "g");
    const env = JSON.parse(first.stdout);                    // used to be preceded by a console.log
    expect(env.result).toMatchObject({ citation: original, upheld: false });
    const replacement: string = env.result.supersededBy;
    expect(replacement).toMatch(/^\[\d{4}\] VJS \d+$/);

    const second = await vjs("appeal", original, "--grounds", "again");
    expect(second.code).toBe(1);
    expect(second.stderr).toContain("is not standing");
    expect(second.stderr).toContain(replacement);

    const { readIndex, readJudgment, lookup } = await import("../src/court/store.js");
    const standing = readIndex().filter(r => r.questionKey === "k:ap").map(r => readJudgment(r.file)!).filter(j => j.status === "standing");
    expect(standing.map(j => j.citation)).toEqual([replacement]);
    expect(lookup("k:ap")!.ruling).toBe("REPLACED");
  }, 180_000);

  it("refuses a filing the court would not write, before the bench sits", async () => {
    const r = await vjs("rule", "a|b", "--question", "Q", "--facts", "F");
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("not a question key");
    expect(fs.existsSync(J(".court", "bench.log.jsonl")) && fs.readFileSync(J(".court", "bench.log.jsonl"), "utf8").includes("a-b")).toBe(false);
  }, 60_000);
});
