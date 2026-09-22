// One advisory lock per repository, held for the duration of a mutating command.
//
// Why repo-wide rather than per-case: the worst corruption available here is not a lost
// history entry, it is a duplicated citation. `nextOrdinal()` is a max+1 scan over
// `.justice/book.json`, so two concurrent sign-offs allocate the SAME `[2026] VPS n` and
// the statute book — whose uniqueness is supposed to be the theorem `citation_unique` —
// ends up holding two different instruments at one citation. A per-case lock would not
// protect the allocator, because the allocator is global. The workload is one human plus
// maybe one script, so serialising whole commands costs nothing and the simplicity IS the
// correctness argument.
//
// Mechanism is `mkdir`, not `open(O_EXCL)`: mkdir is the atomic primitive that behaves
// identically on APFS, ext4 and NFS, and cannot be left half-created.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { R } from "./paths.js";

export interface Lock { release(): void }

interface Owner { pid: number; host: string; cmd: string; at: string }

const lockDir = () => R(".court-lock");
const ownerFile = () => path.join(lockDir(), "owner.json");

function readOwner(): Owner | null {
  try { return JSON.parse(fs.readFileSync(ownerFile(), "utf8")) as Owner; }
  catch { return null; }
}

// Never steal an existing lock. An absent owner file can mean the mkdir winner
// has not written it yet. PID probing also cannot distinguish reuse/permissions,
// and deleting a "stale" directory races another contender replacing that lock.
// Interrupted locks require a supervisor to quiesce court workers before recovery.

function describe(o: Owner | null): string {
  if (!o) return "another vjs command is running in this repo";
  const age = Math.round((Date.now() - Date.parse(o.at)) / 1000);
  return `another vjs command is running in this repo (pid ${o.pid}, \`${o.cmd}\`, started ${age}s ago)`;
}

/**
 * Acquire the repo lock. Fails fast by default — a blocking default would silently queue
 * a caller behind a multi-minute S3 run with no output. Pass waitMs to block.
 */
export async function acquire(cmd: string, opts: { waitMs?: number } = {}): Promise<Lock> {
  const waitMs = opts.waitMs ?? 0;
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      fs.mkdirSync(lockDir());
      const owner: Owner = { pid: process.pid, host: os.hostname(), cmd, at: new Date().toISOString() };
      try { fs.writeFileSync(ownerFile(), JSON.stringify(owner, null, 2), {flag:'wx',mode:0o600}); }
      catch { throw new Error('Court lock initialization failed; supervisor recovery required'); }
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        process.removeListener("exit", release);
        try { fs.rmSync(lockDir(), { recursive: true, force: true }); } catch { /* best effort */ }
      };
      // Best-effort cleanup on normal exit. Deliberately no SIGINT handler: swallowing
      // Ctrl-C to tidy up is a worse failure than leaving a lock a later run can detect.
      process.once("exit", release);
      return { release };
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      const owner = readOwner();
      if (Date.now() >= deadline) {
        throw Object.assign(
          new Error(`${describe(owner)}\n  wait for it to finish, or re-run with --wait <seconds>`),
          { code: 1 }
        );
      }
      await new Promise(r => setTimeout(r, 200));
    }
  }
}

export async function withLock<T>(cmd: string, fn: () => Promise<T>, opts?: { waitMs?: number }): Promise<T> {
  const lk = await acquire(cmd, opts);
  try { return await fn(); } finally { lk.release(); }
}

/** Guard internal entry points that must reuse an already-owned court lock. */
export function assertLockHeld():void {
  const owner=readOwner();
  if(!owner||owner.pid!==process.pid||owner.host!==os.hostname())throw new Error('Current process must own the jurisdiction lock');
}
