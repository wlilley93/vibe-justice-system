// What the renderer will and will not write into Lean.
//
// The statute book is generated from .justice/book.json, and the build of the generated
// file is the enactment. So every string and number in the ledger is, in effect, source
// code. These tests hold the renderer to treating them as data: a title cannot close its
// comment, a field cannot carry an expression, an entry cannot declare itself sovereign,
// and the proof the build accepts must rest on no axiom. None of them needs Lean; the
// tests that compile what is rendered here are in kernel-guards.test.ts.
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { root, setRoot } from "../src/paths.js";
import { leanStr, leanComment, renderBook, renderExamples, type BookEntry } from "../src/kernel/book.js";
import { bookDrift, parseVerdict } from "../src/kernel/gate.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const before = root();
afterEach(() => setRoot(before));

const derived = { type: "derived", parent: { year: 2026, ordinal: 1 } } as const;
const genesis: BookEntry = { year: 2026, ordinal: 1, slug: "genesisInstrument", kind: "charter", rule: { type: "free" },
  entrenched: true, supersedes: [], authority: { type: "sovereign" }, title: "Genesis", summary: "The founding charter." };
const ruling = (over: Partial<BookEntry> = {}): BookEntry => ({ year: 2026, ordinal: 6, slug: "ruling2026N6", kind: "ruling",
  rule: { type: "free" }, entrenched: false, supersedes: [], authority: derived, title: "Ruling on k", summary: "Filed.", ...over });

describe("a Lean string literal", () => {
  it("escapes what Lean reads as an escape and nothing JSON would get wrong", () => {
    expect(leanStr('a"b\\c')).toBe('"a\\"b\\\\c"');
    expect(leanStr("a\nb\tc\rd")).toBe('"a\\nb\\tc\\rd"');
    // JSON.stringify writes \b and \f, which Lean rejects.
    expect(leanStr("a\bb\fc\x7f")).toBe('"a\\x08b\\x0cc\\x7f"');
    expect(leanStr("lean/Vjs/café.lean")).toBe('"lean/Vjs/café.lean"');
  });
});

describe("text inside a Lean comment", () => {
  it("cannot close the comment, open a nested one, or leave its line", () => {
    const s = leanComment("k -/ def x : Nat := 1 /- y\n#eval 1");
    expect(s).not.toContain("-/");
    expect(s).not.toContain("/-");
    expect(s).not.toMatch(/[\r\n]/);
  });

  it("is rendered that way for a ruling's title and summary", () => {
    const hostile = "Ruling on k -/ macro_rules | `(tactic| decide) => `(tactic| sorry) /-- x";
    const out = renderBook([ruling({ title: hostile, summary: "s -/ #eval 1 /-- t" }), genesis]);
    const doc = out.split("\n").find(l => l.startsWith("/-- [2026] VJS 6"))!;
    // One opener at the start and one closer at the end: the title did not add either.
    expect(doc.match(/\/-/g)).toHaveLength(1);
    expect(doc.match(/-\//g)).toHaveLength(1);
    expect(doc.endsWith(" -/")).toBe(true);
    expect(out).not.toMatch(/^macro_rules/m);
  });

  it("keeps a statute's title on its line in the example vectors", () => {
    const statute = ruling({ kind: "statute", slug: "actDemo", title: "Demo\n#eval IO.println 1", rule: { type: "pathForbidden", scope: "zzz/" },
      vectors: { deny: { pathsChanged: ["zzz/a"], recordsAdded: 0 }, allow: { pathsChanged: ["a"], recordsAdded: 0 } } });
    expect(renderExamples([statute, genesis])).not.toMatch(/^#eval/m);
  });
});

describe("what the renderer refuses to write", () => {
  const refuses = (e: unknown, why: RegExp) => expect(() => renderBook([e as BookEntry, genesis])).toThrow(why);

  it("an entry that declares itself sovereign", () => {
    refuses(ruling({ kind: "note", authority: { type: "sovereign" }, entrenched: true }), /only the genesis charter is sovereign/);
    expect(() => renderBook([genesis])).not.toThrow();
  });

  it("a field that is not the plain value the book expects", () => {
    refuses(ruling({ slug: "x : Nat := 1\ndef y" }), /not an instrument/);
    refuses({ ...ruling(), ordinal: "6⟩ }\n#eval 1" }, /not an instrument/);
    refuses({ ...ruling(), kind: "note }\n#eval 1" }, /not an instrument/);
    refuses({ ...ruling(), entrenched: "true }\n#eval 1" }, /not an instrument/);
    refuses({ ...ruling(), supersedes: [{ year: 2026, ordinal: "2⟩]" }] }, /not an instrument/);
    refuses({ ...ruling(), authority: { type: "derived", parent: { year: "2026", ordinal: 1 } } }, /not an instrument/);
    refuses({ ...ruling(), rule: { type: "pathForbidden" } }, /not an instrument/);
  });
});

describe("the proof the build accepts", () => {
  it("is guarded against every axiom, sorry included", () => {
    const out = renderBook([ruling(), genesis]);
    const i = out.indexOf("theorem book_lawful");
    const guard = "/-- info: 'Vjs.book_lawful' does not depend on any axioms -/\n#guard_msgs in\n#print axioms book_lawful\n";
    expect(i).toBeGreaterThan(0);
    expect(out.indexOf(guard)).toBeGreaterThan(i);
  });

  it("includes the example vectors, because Lake builds only what the root imports", () => {
    expect(fs.readFileSync(path.join(repo, "lean", "Vjs.lean"), "utf8")).toMatch(/^import Vjs\.Examples$/m);
  });

  it("is over the book of record: the committed Lean is what the ledger renders", () => {
    setRoot(repo);
    expect(bookDrift()).toBeNull();
  });
});

describe("reading the kernel's verdict", () => {
  it("accepts exactly one verdict on stdout from a process that exited 0", () => {
    expect(parseVerdict(0, "Vps.Verdict.allow\n")).toEqual({ allow: true });
    expect(parseVerdict(0, "Vps.Verdict.deny [{ year := 2026, ordinal := 5 }]\n"))
      .toEqual({ allow: false, cites: [{ year: 2026, ordinal: 5 }] });
    expect(parseVerdict(0, "Vps.Verdict.deny [{ year := 2026, ordinal := 5 },\n { year := 2026, ordinal := 2 }]\n"))
      .toEqual({ allow: false, cites: [{ year: 2026, ordinal: 5 }, { year: 2026, ordinal: 2 }] });
  });

  it("reads nothing else as a verdict", () => {
    expect(parseVerdict(1, "Vps.Verdict.allow")).toBeNull();
    expect(parseVerdict(0, "")).toBeNull();
    expect(parseVerdict(0, "error: unknown constant 'Vps.Verdict.allow'")).toBeNull();
    expect(parseVerdict(0, "Vps.Verdict.allow\nVps.Verdict.allow")).toBeNull();
    expect(parseVerdict(0, "Vps.Verdict.deny []")).toBeNull();
    expect(parseVerdict(0, "Vps.Verdict.deny [{ year := 2026, ordinal := 5 }, oops]")).toBeNull();
  });
});
