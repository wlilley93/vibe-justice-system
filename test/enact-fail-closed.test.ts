// Without the kernel, nothing is enacted and nothing is spent.
//
// enact() used to defer when Lean was absent: it rewrote the book, wrote the law and record
// stubs, appended a line to a ledger no command ever replayed, and returned ok. The caller
// tested only `!res.ok`, so the ruling was filed as standing and an appeal's supersession
// took effect, neither having been put to the kernel. The gate already failed closed in the
// same situation; the door law enters through did not.
//
// The preflight in `rule` matters separately: the bench is convened before the ruling is
// filed, so without it the model is paid for an opinion that then cannot be enacted.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(repo, "node_modules", "tsx", "dist", "cli.mjs");

let jur: string;
let noLake: string;
const realPath = process.env.PATH;

/** Every file under `dir`, relative, with its bytes -- to assert that nothing at all changed. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p); else out[path.relative(dir, p)] = fs.readFileSync(p, "utf8");
    }
  };
  walk(dir);
  return out;
}

beforeAll(() => {
  jur = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-noLean-"));
  fs.copyFileSync(path.join(repo, "vjs.config.json"), path.join(jur, "vjs.config.json"));
  fs.mkdirSync(path.join(jur, ".justice"));
  fs.copyFileSync(path.join(repo, ".justice", "book.json"), path.join(jur, ".justice", "book.json"));
  fs.mkdirSync(path.join(jur, "lean", "Vjs"), { recursive: true });
  // A PATH with node on it and nothing else: `lake` cannot be found, wherever it lives here.
  noLake = fs.mkdtempSync(path.join(os.tmpdir(), "vjs-path-"));
  fs.symlinkSync(process.execPath, path.join(noLake, "node"));
});
afterAll(() => {
  process.env.PATH = realPath;
  fs.rmSync(jur, { recursive: true, force: true });
  fs.rmSync(noLake, { recursive: true, force: true });
});

describe("enactment without the kernel", () => {
  it("refuses with exit code 4 and writes nothing", async () => {
    process.env.PATH = noLake;
    const { setRoot } = await import("../src/paths.js");
    setRoot(jur);
    const { enact } = await import("../src/kernel/enact.js");
    const before = snapshot(jur);
    await expect(enact({
      year: 2026, ordinal: 999, slug: "ruling2026N999", kind: "ruling", rule: { type: "free" },
      entrenched: false, supersedes: null,
      authority: { type: "derived", parent: { year: 2026, ordinal: 1 } },
      title: "Never enacted", summary: "The kernel was not there to check it."
    })).rejects.toMatchObject({ code: 4 });
    expect(snapshot(jur)).toEqual(before);
  });

  it("stops `rule` before the bench sits", async () => {
    const before = snapshot(jur);
    const r = await new Promise<{ code: number | null; stderr: string }>(resolve => {
      execFile(process.execPath,
        [tsx, path.join(repo, "src", "cli.ts"), "--root", jur, "rule", "test:no-kernel",
         "--question", "May this be filed?", "--facts", "There is no kernel."],
        { env: { PATH: noLake, HOME: os.homedir(), VJS_MOCK_LLM: "1" }, cwd: repo },
        (err, _stdout, stderr) => resolve({ code: err ? (err as any).code : 0, stderr }));
    });
    expect(r.stderr).toContain("the kernel is unavailable");
    expect(r.code).toBe(4);
    // No bench log, no opinion, no judgment, no book change: the model was never called.
    expect(snapshot(jur)).toEqual(before);
  }, 30_000);
});
