// The thin shell between the world and the kernel: what is handed to Lean, and what is read
// back. None of this needs the toolchain.
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setRoot } from "../src/paths.js";
import { parseVerdict, stagedFacts, rangeFacts } from "../src/kernel/gate.js";
import { leanStr, leanComment, renderBook, renderExamples, type BookEntry } from "../src/kernel/book.js";
import { SEED } from "../src/kernel/seed.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-facts-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("reading the kernel's verdict", () => {
  it("reads an allow and a denial", () => {
    expect(parseVerdict(0, "Vps.Verdict.allow\n")).toEqual({ allow: true });
    expect(parseVerdict(0, "Vps.Verdict.deny [{ year := 2026, ordinal := 5 }]\n"))
      .toEqual({ allow: false, cites: [{ year: 2026, ordinal: 5 }] });
    expect(parseVerdict(0, "Vps.Verdict.deny [{ year := 2026, ordinal := 5 },\n  { year := 2027, ordinal := 12 }]"))
      .toEqual({ allow: false, cites: [{ year: 2026, ordinal: 5 }, { year: 2027, ordinal: 12 }] });
  });

  // The old check was `out.includes("Vps.Verdict.allow")` over stdout and stderr together.
  it.each([
    ["a failed process that printed an allow", 1, "Vps.Verdict.allow"],
    ["a timeout", undefined, "Vps.Verdict.allow"],
    ["an allow among other output", 0, "error: unknown constant\nVps.Verdict.allow"],
    ["a diagnostic that quotes the words", 0, 'x.lean:2:5: error: "Vps.Verdict.allow" is not a path'],
    ["a denial that cites nothing", 0, "Vps.Verdict.deny []"],
    ["a denial with something else in the list", 0, "Vps.Verdict.deny [{ year := 2026, ordinal := 5 }, oops]"],
    ["nothing", 0, ""],
  ])("refuses to read a verdict out of %s", (_what, code, out) => {
    expect(parseVerdict(code as number | undefined, out)).toBeNull();
  });
});

describe("handing text to Lean", () => {
  it("writes string literals Lean accepts, including the two JSON gets wrong", () => {
    expect(leanStr("gate/pre-commit")).toBe('"gate/pre-commit"');
    expect(leanStr('a"b\\c')).toBe('"a\\"b\\\\c"');
    expect(leanStr("a\nb\tc\rd")).toBe('"a\\nb\\tc\\rd"');
    expect(leanStr("a\fb\bc\x7f")).toBe('"a\\x0cb\\x08c\\x7f"');   // JSON.stringify: \f and \b
    expect(leanStr("café/日本")).toBe('"café/日本"');
  });

  it("cannot be talked out of a comment", () => {
    expect(leanComment("k -/ def injected : Nat := 42 /- x")).not.toMatch(/-\/|\/-/);
    expect(leanComment("one\ntwo\r\nthree")).toBe("one two three");
  });

  it("renders a hostile title as inert text, and guards the proof against axioms", () => {
    const hostile: BookEntry = {
      year: 2026, ordinal: 77, slug: "ruling2026N77", kind: "ruling", rule: { type: "free" },
      entrenched: false, supersedes: null, authority: { type: "derived", parent: { year: 2026, ordinal: 1 } },
      title: "Ruling on k -/ macro_rules | `(tactic| decide) => `(tactic| sorry) /- ",
      summary: "Filed from case x -/ #eval 1 /- y.\nsecond line"
    };
    const out = renderBook([hostile, ...SEED]);
    const doc = out.split("\n").find(l => l.includes("[2026] VJS 77"))!;
    expect(doc.startsWith("/-- ")).toBe(true);
    expect(doc.endsWith(" -/")).toBe(true);
    expect(doc.slice(4, -3)).not.toMatch(/-\/|\/-/);
    expect(out).toContain("#guard_msgs in\n#print axioms book_lawful");
    // Line comments in the vectors: a newline in a statute's title must not start a new line.
    const statute: BookEntry = { ...SEED[4], title: "Gate Integrity Act\n#eval 1" };
    expect(renderExamples([statute, ...SEED.filter(e => e.ordinal !== 5)])).not.toMatch(/^#eval 1/m);
  });
});

describe("asking git what changed", () => {
  // git returning nothing because it FAILED was read as "nothing changed", and allowed.
  it("fails closed where git cannot answer", async () => {
    setRoot(tmp);
    const env = process.env.GIT_CEILING_DIRECTORIES;
    process.env.GIT_CEILING_DIRECTORIES = path.dirname(tmp);
    try {
      await expect(stagedFacts()).rejects.toMatchObject({ code: 1, message: expect.stringContaining("cannot be judged") });
      await expect(rangeFacts("HEAD~1", "HEAD")).rejects.toMatchObject({ code: 1 });
    } finally {
      if (env === undefined) delete process.env.GIT_CEILING_DIRECTORIES; else process.env.GIT_CEILING_DIRECTORIES = env;
    }
  });

  it("will not take an option for a revision", () => {
    expect(() => rangeFacts("--output=/tmp/x", "HEAD")).toThrow(/not a revision/);
  });
});
