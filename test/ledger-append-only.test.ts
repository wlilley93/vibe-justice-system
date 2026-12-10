// The two things the kernel cannot see: the book before this one, and the book in the index.
//
// `Lawful` is a property of one book. It says nothing about whether that book still holds
// what yesterday's did, or whether the book being compiled is the one the commit carries.
// Both gaps let a statute disappear and the change it forbade go through (record/0205).
// These drive real git over a throwaway ledger; they need no Lean.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { root, setRoot } from "../src/paths.js";
import { ledgerRegression, unstagedLaw, hasHead } from "../src/kernel/gate.js";

type Entry = Record<string, unknown> & { ordinal: number };
const derived = { type: "derived", parent: { year: 2026, ordinal: 1 } };
const genesis: Entry = { year: 2026, ordinal: 1, slug: "genesisInstrument", kind: "charter", rule: { type: "free" },
  entrenched: true, supersedes: [], authority: { type: "sovereign" }, title: "Genesis", summary: "g" };
const statute = (ordinal: number, scope: string, over: Partial<Entry> = {}): Entry => ({ year: 2026, ordinal, slug: `act${ordinal}`,
  kind: "statute", rule: { type: "pathForbidden", scope }, entrenched: false, supersedes: null, authority: derived,
  title: `Act ${ordinal}`, summary: "s", ...over });
const ruling = (ordinal: number, over: Partial<Entry> = {}): Entry => ({ year: 2026, ordinal, slug: `ruling2026N${ordinal}`,
  kind: "ruling", rule: { type: "free" }, entrenched: false, supersedes: [], authority: derived,
  title: `Ruling ${ordinal}`, summary: "s", ...over });

// Newest first, as the ledger is kept: the old book is always the tail.
const BASE: Entry[] = [ruling(3), statute(2, "gate/"), genesis];

let repo: string;
const before = root();
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] }).toString();
const write = (entries: Entry[]) => fs.writeFileSync(path.join(repo, ".justice", "book.json"), JSON.stringify(entries, null, 2));
const commit = (m: string) => { git("add", "-A"); git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", m); return git("rev-parse", "HEAD").trim(); };

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-ledger-"));
  git("init", "-q", "-b", "main");
  fs.mkdirSync(path.join(repo, ".justice"));
  fs.writeFileSync(path.join(repo, "README.md"), "x\n");
  setRoot(repo);
});
afterEach(() => { setRoot(before); fs.rmSync(repo, { recursive: true, force: true }); });

describe("the book only grows between commits", () => {
  it("accepts a book that is the old book with instruments added on top", async () => {
    write(BASE); const a = commit("base");
    write([ruling(5), statute(4, "law/"), ...BASE]); const b = commit("grow");
    expect(await ledgerRegression(a, b)).toBeNull();
    expect(await ledgerRegression(a, a)).toBeNull();
  });

  it("names a removed instrument", async () => {
    write(BASE); const a = commit("base");
    write(BASE.filter(e => e.ordinal !== 2)); const b = commit("drop the statute");
    expect(await ledgerRegression(a, b)).toMatch(/lost 1 instrument/);
  });

  it("names an altered instrument, even when the count is unchanged or larger", async () => {
    write(BASE); const a = commit("base");
    write([ruling(4), ruling(3), statute(2, "elsewhere/"), genesis]); const b = commit("move the statute's scope");
    expect(await ledgerRegression(a, b)).toMatch(/altered or reordered \(\[2026\] VJS 2\)/);
  });

  it("names a reordering", async () => {
    write(BASE); const a = commit("base");
    write([statute(2, "gate/"), ruling(3), genesis]); const b = commit("reorder");
    expect(await ledgerRegression(a, b)).toMatch(/altered or reordered/);
  });

  it("does not mind key order or whitespace inside an instrument", async () => {
    write(BASE); const a = commit("base");
    const shuffled = BASE.map(e => Object.fromEntries(Object.entries(e).reverse())) as Entry[];
    fs.writeFileSync(path.join(repo, ".justice", "book.json"), JSON.stringify(shuffled)); const b = commit("reformat");
    expect(await ledgerRegression(a, b)).toBeNull();
  });

  it("names a removed ledger, and asks nothing of a history that had none", async () => {
    const a = commit("no ledger yet");
    write(BASE); const b = commit("found the book");
    expect(await ledgerRegression(a, b)).toBeNull();
    fs.rmSync(path.join(repo, ".justice", "book.json")); const c = commit("remove it");
    expect(await ledgerRegression(b, c)).toMatch(/was removed/);
  });

  it("compares the staged book with HEAD, which is what the commit hook judges", async () => {
    expect(await hasHead()).toBe(false);
    write(BASE); commit("base");
    expect(await hasHead()).toBe(true);
    write(BASE.filter(e => e.ordinal !== 2)); git("add", "-A");
    expect(await ledgerRegression("HEAD", "")).toMatch(/lost 1 instrument/);
  });

  it("refuses a base it cannot find instead of treating it as an empty book", async () => {
    write(BASE); commit("base");
    await expect(ledgerRegression("0123456789012345678901234567890123456789", "HEAD")).rejects.toThrow(/no commit/);
    await expect(ledgerRegression("--output=x", "HEAD")).rejects.toThrow(/no commit/);
  });
});

describe("the law that judges a commit is the law in that commit", () => {
  beforeEach(() => { write(BASE); commit("base"); });

  it("lets the working book judge when it is the staged book", async () => {
    expect(await unstagedLaw()).toBeNull();
  });

  it("lets a ruling that is filed and not yet staged stand, because it cannot change a verdict", async () => {
    write([ruling(5, { supersedes: [{ year: 2026, ordinal: 3 }] }), ruling(4), ...BASE]);
    expect(await unstagedLaw()).toBeNull();
  });

  it("refuses when the working book has lost a staged instrument", async () => {
    write(BASE.filter(e => e.ordinal !== 2));
    expect(await unstagedLaw()).toMatch(/missing 1 instrument\(s\) that are staged/);
  });

  it("refuses when the working book alters a staged instrument", async () => {
    write([ruling(3), statute(2, "elsewhere/"), genesis]);
    expect(await unstagedLaw()).toMatch(/alters instruments that are staged/);
  });

  it("refuses an unstaged instrument with an operative rule", async () => {
    write([statute(4, "law/"), ...BASE]);
    expect(await unstagedLaw()).toMatch(/\[2026\] VJS 4 is in the working tree but not staged/);
  });

  it("refuses an unstaged instrument that retires an operative rule, whatever its own rule", async () => {
    write([statute(4, "", { rule: { type: "free" }, supersedes: [{ year: 2026, ordinal: 3 }, { year: 2026, ordinal: 2 }] }), ...BASE]);
    expect(await unstagedLaw()).toMatch(/\[2026\] VJS 4 is in the working tree but not staged/);
  });

  it("stops refusing once the law is staged", async () => {
    write([statute(4, "law/"), ...BASE]); git("add", "-A");
    expect(await unstagedLaw()).toBeNull();
  });

  it("has nothing to compare in a jurisdiction that does not keep its ledger in git", async () => {
    fs.writeFileSync(path.join(repo, ".gitignore"), ".justice/\n");
    git("rm", "-q", "--cached", ".justice/book.json");
    commit("stop tracking the ledger");
    write(BASE.filter(e => e.ordinal !== 2));
    expect(await unstagedLaw()).toBeNull();
  });
});
