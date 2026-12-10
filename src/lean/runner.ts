// The Lean toolchain probe (§7.5). There is no deferred mode: a command that needs the
// kernel and cannot reach it fails closed, before it writes anything or spends anything.
import { execa } from "execa";
import { leanDir } from "../paths.js";

let leanChecked: boolean | null = null;
export async function leanAvailable(): Promise<boolean> {
  if (leanChecked !== null) return leanChecked;
  try { await execa("lake", ["--version"], { cwd: leanDir(), timeout: 20000 }); leanChecked = true; }
  catch { leanChecked = false; }
  return leanChecked;
}

/** Throw (exit 4) unless the kernel can be consulted. `what` names the act that was refused. */
export async function requireKernel(what: string): Promise<void> {
  if (await leanAvailable()) return;
  throw Object.assign(new Error(
    `the kernel is unavailable, so ${what}.\n` +
    "  Nothing was written. An instrument the kernel has not checked is not law.\n" +
    "  Install the pinned toolchain (elan; see lean/lean-toolchain) and retry."
  ), { code: 4 });
}
