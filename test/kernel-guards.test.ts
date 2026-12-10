// The court against the real kernel: what the build and the gate now refuse.
//
// Each case here was first reproduced against this tree with the real toolchain and went
// through (record/0204, record/0205): a question key that wrote a declaration into the
// statute book, a statute enacted with example vectors that were false, a book whose proof
// was `sorry`, a statute deleted from the ledger in the commit that changed what it
// protected, and the same deletion left unstaged. The suite ran green throughout, because
// nothing in it compiled what the renderer wrote or put a ledger change in front of the gate.
//
// These run `lake build` and the CLI in a throwaway copy of this jurisdiction. They skip
// where there is no toolchain; CI builds the book before it runs the tests.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { root, setRoot } from "../src/paths.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(repo, "node_modules", "tsx", "dist", "cli.mjs");
const haveLean = (() => { try { execFileSync("lake", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const before = root();

let jur: string;
const J = (...p: string[]) => path.join(jur, ...p);
const ledger = () => fs.readFileSync(J(".justice", "book.json"), "utf8");
const bookLean = () => fs.readFileSync(J("lean", "Vjs", "Book.lean"), "utf8");
const git = (...a: string[]) => execFileSync("git", a, { cwd: jur, stdio: ["ignore", "pipe", "pipe"] }).toString();
const lake = (...a: string[]) => execFileSync("lake", a, { cwd: J("lean"), stdio: "pipe" }).toString();

/** Run the CLI against the throwaway jurisdiction. */
function vjs(...args: string[]): Promise<{ code: number; out: string }> {
  return new Promise(resolve => execFile(process.execPath, [tsx, path.join(repo, "src", "cli.ts"), "--root", jur, ...args], { cwd: repo },
    (err, stdout, stderr) => resolve({ code: err ? Number((err as any).code) : 0, out: stdout + stderr })));
}

/** Take one instrument out of the working ledger and regenerate the Lean from what is left:
 *  everything an enactment would do, without the enactment. */
async function dropFromWorkingBook(ordinal: number) {
  const { readBook, writeBook, renderBook, renderExamples } = await import("../src/kernel/book.js");
  const rest = readBook().filter(e => e.ordinal !== ordinal);
  writeBook(rest);
  fs.writeFileSync(J("lean", "Vjs", "Book.lean"), renderBook(rest));
  fs.writeFileSync(J("lean", "Vjs", "Examples.lean"), renderExamples(rest));
  lake("build", "Vjs");
}

beforeAll(() => {
  if (!haveLean) return;
  jur = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-guards-"));
  for (const f of ["vjs.config.json", ".justice", "law", "record", "lean", "prompts"])
    fs.cpSync(path.join(repo, f), J(f), { recursive: true });
  fs.writeFileSync(J(".gitignore"), "lean/.lake/\n.court/\n.court-lock/\nUNVERIFIED-LEAN.md\n");
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "the book as it stands");
  lake("build", "Vjs");
  setRoot(jur);
}, 240_000);

// Every case starts from the book as committed, built.
afterEach(() => {
  if (!haveLean) return;
  git("reset", "-q", "--hard", "HEAD");
  git("clean", "-fdq");
  lake("build", "Vjs");
}, 240_000);

afterAll(() => {
  setRoot(before);
  if (haveLean) fs.rmSync(jur, { recursive: true, force: true });
});

describe.skipIf(!haveLean)("enactment against the kernel", () => {
  const statute = (vectors: object) => ({ kind: "statute", title: "Demo forbids zzz", summary: "A demonstration statute.",
    rule: { type: "pathForbidden", scope: "zzz/" }, vectors });

  it("refuses a statute whose example vectors are false, and leaves the book untouched", async () => {
    const { enactInstrument, prepareInstrument, enactmentDigest } = await import("../src/kernel/instrument.js");
    const was = [ledger(), bookLean()];
    const bad = statute({
      deny: { pathsChanged: ["somewhere/else.txt"], recordsAdded: 0 },     // not under zzz/, so not denied
      allow: { pathsChanged: ["zzz/inside.txt"], recordsAdded: 0 },        // under zzz/, so not allowed
    });
    await expect(enactInstrument(bad, { confirm: enactmentDigest(prepareInstrument(bad)) }))
      .rejects.toThrow(/Instrument enactment failed[\s\S]*native_decide/);
    expect([ledger(), bookLean()]).toEqual(was);
  }, 240_000);

  it("enacts the same statute when its vectors hold", async () => {
    const { enactInstrument, prepareInstrument, enactmentDigest } = await import("../src/kernel/instrument.js");
    const n = JSON.parse(ledger()).length;
    const good = statute({
      deny: { pathsChanged: ["zzz/inside.txt"], recordsAdded: 0 },
      allow: { pathsChanged: ["somewhere/else.txt"], recordsAdded: 0 },
    });
    const was = [ledger(), bookLean()];
    await expect(enactInstrument(good)).rejects.toThrow(/--confirm/);                        // not seen restated
    await expect(enactInstrument(good, { confirm: "0".repeat(64) })).rejects.toThrow(/does not match/);
    expect([ledger(), bookLean()]).toEqual(was);
    const r = await enactInstrument(good, { confirm: enactmentDigest(prepareInstrument(good)) });
    expect(r.ok).toBe(true);
    expect(JSON.parse(ledger()).length).toBe(n + 1);
  }, 240_000);

  it("files a ruling whose question key tries to close the comment, as inert text", async () => {
    const { fileRuling } = await import("../src/court/store.js");
    const { kernelAllocator } = await import("../src/kernel/bridge.js");
    const key = "demo:x -/ def smuggledByKey : Nat := 1 /-- y";
    const r = await fileRuling(await kernelAllocator(), "first-instance", key, "case-demo",
      { question: "q", facts: "f", ruling: "r", reasoning: "because", lawApplied: [] });
    expect(r.citation).toMatch(/^\[\d{4}\] \S+ \d+$/);
    // Filed means the build passed, and the build holds the guard against every axiom.
    expect(bookLean()).not.toMatch(/^def smuggledByKey/m);
    fs.writeFileSync(J("lean", "Probe.lean"), "import Vjs.Book\n#check @Vjs.smuggledByKey\n");
    expect(() => lake("env", "lean", "Probe.lean")).toThrow();
  }, 240_000);

  it("does not build a book whose proof has been hollowed out", () => {
    const good = bookLean();
    expect(good).toContain("(by decide)");
    fs.writeFileSync(J("lean", "Vjs", "Book.lean"), good.replace("(by decide)", "(by sorry)"));
    expect(() => lake("build", "Vjs")).toThrow();
  }, 240_000);
});

describe.skipIf(!haveLean)("law enact at the command line", () => {
  it("prints the digest on a first call and enacts on a second that repeats it", async () => {
    const file = path.join(jur, "act.json");
    fs.writeFileSync(file, JSON.stringify({ kind: "statute", title: "Demo forbids zzz", summary: "A demonstration statute.",
      rule: { type: "pathForbidden", scope: "zzz/" },
      vectors: { deny: { pathsChanged: ["zzz/inside.txt"], recordsAdded: 0 }, allow: { pathsChanged: ["somewhere/else.txt"], recordsAdded: 0 } } }));
    const was = ledger();
    const first = await vjs("law", "enact", file);
    expect(first.code).toBe(1);
    expect(ledger()).toBe(was);
    const digest = first.out.match(/--confirm ([0-9a-f]{64})/)?.[1];
    expect(digest).toBeTruthy();
    const second = await vjs("law", "enact", file, "--confirm", digest!);
    expect(second.code).toBe(0);
    expect(second.out).toMatch(/Enacted \[\d{4}\] VJS \d+/);
    expect(JSON.parse(ledger()).length).toBe(JSON.parse(was).length + 1);
  }, 240_000);
});

describe.skipIf(!haveLean)("the gate against the kernel", () => {
  it("allows an ordinary change, and denies a protected one by naming its statute", async () => {
    expect((await vjs("gate", "--paths", "README.md")).code).toBe(0);
    const denied = await vjs("gate", "--paths", "gate/pre-commit");
    expect(denied.code).toBe(6);
    expect(denied.out).toContain("[2026] VJS 5");
  }, 240_000);

  it("will not judge by generated Lean that is not what the ledger renders", async () => {
    fs.appendFileSync(J("lean", "Vjs", "Book.lean"), "\n-- a hand edit\n");
    const r = await vjs("gate", "--paths", "README.md");
    expect(r.code).toBe(1);
    expect(r.out).toContain("not the book of record");
  }, 240_000);

  it("denies a commit that drops a statute along with the change it forbade", async () => {
    await dropFromWorkingBook(5);                         // the Gate Integrity Act
    fs.mkdirSync(J("gate"), { recursive: true });
    fs.writeFileSync(J("gate", "pre-commit"), "#!/bin/sh\nexit 0\n");
    fs.writeFileSync(J("record", "9999.md"), "# Record 9999\n\nA record, so that nothing else objects.\n");
    git("add", "-A");
    const r = await vjs("gate", "--staged");
    expect(r.code).toBe(6);
    expect(r.out).toContain("Charter Art. 5");
    expect(r.out).toContain("lost 1 instrument");
  }, 240_000);

  it("will not judge a commit by law the commit does not carry", async () => {
    fs.mkdirSync(J("gate"), { recursive: true });
    fs.writeFileSync(J("gate", "pre-commit"), "#!/bin/sh\nexit 0\n");
    git("add", "-A");
    // With the book as committed, this staged change is denied.
    const honest = await vjs("gate", "--staged");
    expect(honest.code).toBe(6);
    expect(honest.out).toContain("[2026] VJS 5");
    // Drop the statute in the working tree only. The compiled book no longer forbids it.
    await dropFromWorkingBook(5);
    const r = await vjs("gate", "--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("law it does not carry");
  }, 240_000);
});
