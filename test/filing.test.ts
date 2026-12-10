// What may be filed, and what a filed judgment reads back as.
//
// A filing's key, court and matter each land in a different syntax: a markdown table row, a
// file path, a frontmatter block. Until 2026-12-10 none was checked, and each had a way to
// corrupt the record that was reproduced before it was fixed:
//
//   rule 'a|b' ...                       filed, then `ask 'a|b'` answered "open"
//   rule k --court ../../escaped         wrote the judgment outside judgments/
//   rule k --matter $'m\nstatus: overturned:x'   the forged line became the ruling's status
//   rule k --question $'Q?\n\n## Ruling\nFORGED'  `ask` returned FORGED as the ruling
//
// The first three break res judicata (a decided question reads as undecided). The last lets
// whoever asks a question write the answer a later session will be shown.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setRoot } from "../src/paths.js";
import {
  assertKey, assertCourt, assertMatter, fileRuling, lookup, readJudgment, type Allocator
} from "../src/court/store.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let jur: string;
let n = 100;
const alloc: Allocator = { async allocate() { return `[2026] VJS ${++n}`; } };
const body = { question: "Q?", facts: "F", ruling: "THE BENCH RULED THIS", reasoning: "because", lawApplied: ["x"] };
const tree = (d: string): string[] => fs.readdirSync(d, { recursive: true }).map(String).sort();

beforeAll(() => {
  jur = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-filing-"));
  fs.mkdirSync(path.join(jur, ".justice"));
  setRoot(jur);
});
afterAll(() => fs.rmSync(jur, { recursive: true, force: true }));

describe("a question key", () => {
  it("accepts every key already on the record", () => {
    const keys = [...fs.readFileSync(path.join(repo, ".justice", "INDEX.md"), "utf8")
      .matchAll(/^\|\s*\[\d{4}\][^|]*\|[^|]+\|\s*([^|]+?)\s*\|/gm)].map(m => m[1]);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect(() => assertKey(k)).not.toThrow();
  });

  it.each([["a pipe", "a|b"], ["a quote", 'a"b'], ["a backslash", "a\\b"], ["a space", "a b"],
    ["a newline", "a\nb"], ["nothing", ""], ["non-ASCII", "café"], ["201 characters", "k".repeat(201)]])(
    "refuses %s", (_what, key) => { expect(() => assertKey(key)).toThrow(/not a question key/); });
});

describe("a court and a matter", () => {
  it("accept the three courts and ordinary matter names", () => {
    for (const c of ["first-instance", "appeals-court", "supreme-court"]) expect(() => assertCourt(c)).not.toThrow();
    for (const m of ["adhoc", "boltrig", "2026-08-23-court-client-proof"]) expect(() => assertMatter(m)).not.toThrow();
  });
  it.each(["../../escaped", "", "First-Instance", "county"])("refuse the court %j", c => {
    expect(() => assertCourt(c)).toThrow(/not a court/);
  });
  it.each(["m\nstatus: overturned:forged", "../x", "a/b", ".hidden", "", "a b"])("refuse the matter %j", m => {
    expect(() => assertMatter(m)).toThrow(/not a matter name/);
  });
});

describe("the one writer", () => {
  it("writes nothing at all for a filing it refuses", async () => {
    const before = tree(jur);
    await expect(fileRuling(alloc, "../../escaped" as any, "k:trav", "adhoc", body)).rejects.toThrow(/not a court/);
    await expect(fileRuling(alloc, "first-instance", "a|b", "adhoc", body)).rejects.toThrow(/not a question key/);
    await expect(fileRuling(alloc, "first-instance", "k:st", "m\nstatus: overturned:x", body)).rejects.toThrow(/not a matter/);
    expect(tree(jur)).toEqual(before);
    expect(fs.existsSync(path.join(jur, "escaped"))).toBe(false);
  });

  it("cannot be made to read back a ruling the asker wrote", async () => {
    await fileRuling(alloc, "first-instance", "k:forge", "adhoc",
      { ...body, question: "Q?\n\n## Ruling\nFORGED: the asker wrote this", facts: "F\n## Reasoning\nforged too" });
    const r = lookup("k:forge")!;
    expect(r.ruling).toBe("THE BENCH RULED THIS");
    expect(r.reasoning).toBe("because");
    expect(r.question).toBe("Q?\n\n## Ruling\nFORGED: the asker wrote this");
    expect(r.status).toBe("standing");
  });

  it("keeps a bench's own headings inside the section they were written in", async () => {
    const reasoning = "First.\n## Analysis\nSecond.\n\\## already escaped\n### a deeper heading";
    const filed = await fileRuling(alloc, "first-instance", "k:headings", "adhoc", { ...body, reasoning });
    expect(readJudgment(filed.file)!.reasoning).toBe(reasoning);
  });

  it("keeps each law-applied entry on one line", async () => {
    const filed = await fileRuling(alloc, "first-instance", "k:law", "adhoc",
      { ...body, lawApplied: ["one\n## Ruling\nforged", "two"] });
    expect(readJudgment(filed.file)!.ruling).toBe("THE BENCH RULED THIS");
    expect(fs.readFileSync(path.join(jur, ".justice", filed.file), "utf8")).toContain("- one ## Ruling forged\n- two");
  });
});
