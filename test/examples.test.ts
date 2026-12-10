// The example vectors are the falsifiability witnesses of Charter Art. 8: every operative
// rule shows one change it denies and one it allows. enact() refuses a rule without them.
//
// For as long as lean/Vjs.lean imported only Vjs.Book, none of that was checked. Lake
// builds what the library root reaches, Examples.lean was not reachable, and so a vector
// could be flipped from deny to allow with `lake build` and CI both still green (measured
// 2026-12-10). The vectors were generated, committed and decorative.
//
// Compiling them exposed the second half: renderExamples emitted vectors for superseded
// statutes, whose deny vectors are false by construction once they are superseded.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readBook, renderBook, renderExamples, type BookEntry } from "../src/kernel/book.js";
import { SEED } from "../src/kernel/seed.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => fs.readFileSync(path.join(repo, p), "utf8");

describe("the example vectors", () => {
  it("are reachable from the library root, so lake compiles them", () => {
    expect(read("lean/Vjs.lean")).toMatch(/^import Vjs\.Examples$/m);
  });

  it("are, with the book, exactly what the ledger renders", () => {
    const book = readBook();
    expect(read("lean/Vjs/Book.lean")).toBe(renderBook(book));
    expect(read("lean/Vjs/Examples.lean")).toBe(renderExamples(book));
  });

  it("are emitted for every operative rule in force", () => {
    const out = renderExamples(SEED);
    for (const slug of ["actJudgmentIntegrity", "actCitatorIntegrity", "actRecordDiscipline", "actGateIntegrity"])
      expect(out).toContain(`${slug}.cite`);
  });

  it("sit beside a book whose supersession is a list, as kernel contract v1.0.0 requires", () => {
    const repeal: BookEntry = {
      year: 2026, ordinal: 99, slug: "repealGateIntegrity", kind: "statute", rule: { type: "free" },
      entrenched: false, supersedes: { year: 2026, ordinal: 5 },
      authority: { type: "derived", parent: { year: 2026, ordinal: 1 } },
      title: "Repeal", summary: "Supersedes the Gate Integrity Act."
    };
    const out = renderBook([repeal, ...SEED]);
    expect(out).toContain("supersedes := [⟨2026, 5⟩]");
    expect(out).toContain("supersedes := []");
    expect(out).not.toMatch(/supersedes := (none|some)/);
  });

  it("are dropped for a rule that has been superseded", () => {
    const repeal: BookEntry = {
      year: 2026, ordinal: 99, slug: "repealGateIntegrity", kind: "statute", rule: { type: "free" },
      entrenched: false, supersedes: { year: 2026, ordinal: 5 },
      authority: { type: "derived", parent: { year: 2026, ordinal: 1 } },
      title: "Repeal", summary: "Supersedes the Gate Integrity Act."
    };
    const out = renderExamples([repeal, ...SEED]);
    expect(out).not.toContain("actGateIntegrity.cite");
    expect(out).toContain("actRecordDiscipline.cite");
  });
});
