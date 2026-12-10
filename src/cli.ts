#!/usr/bin/env node
/**
 * VJS — the court, standing on its own.
 *
 * v1 was a prose realm: real doctrine, nothing enforced. v2 was a Rust kernel that needed
 * ever more law to trust itself. v3 is neither: the court is a small TypeScript program over
 * a Lean statute book it does not own, consumed as a pinned dependency from the Vibe Proof
 * System. What is proved stays proved upstream; what is judged stays judged here.
 *
 * WHAT THIS IS FOR, and why it is separate.
 *
 * A court answers one question — "has this been decided, and what was decided" — for
 * arbitrary questions, and remembers the answer. Nothing about that requires a repository,
 * a specification, or a build. Rulings carry `rule: free`: they have a citation, a standing,
 * an authority chain and a payload, and they bind nothing by themselves. That is precisely
 * what makes the court reusable — an operational decision ("may this deploy divert egress?")
 * is a question with a key, exactly like a modelling decision.
 *
 * THE ONE BOUNDARY. `lookup(questionKey)` is an EXACT match on a hashed key. That exactness
 * IS res judicata. `search` is a separate, human-facing affordance and is never wired into
 * lookup — a ranking function anywhere near the memo table would let the same question be
 * answered two ways while the theorem still compiled.
 *
 * Exit codes: 0 ok · 2 human gate · 4 lean · 5 provider · 6 constitutional denial · 1 error.
 */
import { Command } from "commander";
import fs from "node:fs";
import path from "node:path";
import { R, root, setRoot, resolveRoot, invocationCwd } from "./paths.js";
import { setOutMode, say, warn, finish, fail } from "./out.js";
import { withLock } from "./lock.js";

const program = new Command().name("vjs")
  .description("The court: precedent, rulings, appeals and res judicata over a proved statute book.");

const die = (e: any): never => fail("vjs", e);

const bookExists = () => fs.existsSync(R(".justice", "book.json"));

program
  .option("--root <path>", "jurisdiction root (default: $VJS_ROOT, else nearest ancestor with vjs.config.json)")
  .option("--config <path>", "path to vjs.config.json")
  .option("--provider <p>", "llm provider: cli | api | mock")
  .option("--wait <seconds>", "wait for the jurisdiction lock instead of failing fast", "0")
  .option("--json", "emit one machine-readable envelope on stdout");

program.hook("preSubcommand", (cmd) => {
  const o = cmd.opts();
  if (o.config) process.env.VJS_CONFIG = path.resolve(invocationCwd, o.config);
  if (o.provider) process.env.VJS_PROVIDER = o.provider;
  if (o.json) setOutMode("json");
  setRoot(resolveRoot(o.root));
});

const mutating = <A extends unknown[]>(name: string, fn: (...a: A) => Promise<void> | void) =>
  async (...a: A) => {
    const waitMs = Number(program.opts().wait ?? 0) * 1000;
    try { await withLock(name, async () => { await fn(...a); }, { waitMs }); }
    catch (e) { die(e); }
  };

// ---------------------------------------------------------------- the record

program.command("ask <key>")
  .description("has this question been decided? (exact key — this is res judicata, not search)")
  .action(async (key: string) => {
    const { lookup } = await import("./court/store.js");
    const r = lookup(key);
    if (!r) { say(`open: no standing ruling on ${key}`); finish("ask", { result: { key, standing: null } }); }
    say(`${r.citation}  ${r.court}  ${r.status}`);
    say(`  ${r.question}`);
    say(`  ${r.ruling}`);
    finish("ask", { result: { key, standing: r } });
  });

program.command("rule <key>")
  .description("put a question to the bench and file the ruling")
  .requiredOption("--question <q>", "the question, in words")
  .requiredOption("--facts <f>", "the facts the ruling is about")
  .option("--matter <m>", "what this question arose from", "adhoc")
  .option("--court <c>", "first-instance | appeals-court | supreme-court", "first-instance")
  .action(mutating("rule", async (key: string, o: any) => {
    const { lookup, fileRuling, assertKey, assertCourt, assertMatter } = await import("./court/store.js");
    // Before anything is looked up or spent: a filing the court would refuse to write.
    assertKey(key); assertCourt(o.court); assertMatter(o.matter);
    const { firstInstance } = await import("./court/bench.js");
    const { getProvider, loadConfig } = await import("./llm/provider.js");
    const { kernelAllocator } = await import("./kernel/bridge.js");

    // Res judicata, enforced before anything is spent: a settled question is answered from
    // the record, not re-litigated. This is the fast path the theorem is about.
    const standing = lookup(key);
    if (standing) {
      say(`already decided: ${standing.citation}`);
      say(`  ${standing.ruling}`);
      finish("rule", { result: { key, reused: true, ruling: standing } });
    }

    // Filing a ruling enacts it, and enactment needs the kernel. Check before the bench
    // sits: otherwise the model is paid for an opinion that then cannot be filed.
    if (bookExists()) await (await import("./lean/runner.js")).requireKernel("no ruling can be filed");

    const cfg = loadConfig();
    const provider = await getProvider(cfg);
    const opinion = await firstInstance(provider, cfg, o.matter, { key, text: o.question, facts: o.facts }, "");
    const alloc = await kernelAllocator();
    const filed = await fileRuling(alloc, o.court, key, o.matter, {
      question: o.question, facts: o.facts,
      ruling: opinion.ruling, reasoning: opinion.reasoning, lawApplied: opinion.lawApplied
    });
    say(`${filed.citation} filed -> ${filed.file}`);
    finish("rule", { result: { key, reused: false, ruling: filed } });
  }));

program.command("appeal <citation>")
  .description("challenge a standing ruling; three benches and a synthesis")
  .requiredOption("--grounds <g>")
  .action(mutating("appeal", async (cit: string, o: any) => {
    const { runAppeal } = await import("./appeal.js");
    // Same precondition as `rule`, and dearer to skip: an appeal convenes four benches.
    if (bookExists()) await (await import("./lean/runner.js")).requireKernel("no appeal can be decided");
    const out = await runAppeal(cit, o.grounds);
    if (out.upheld) { say("UPHELD — the original ruling stands."); say(out.reasoning); }
    else say(`OVERTURNED — ${out.citation} superseded by ${out.supersededBy}`);
    finish("appeal", { result: out });
  }));

program.command("search <query>")
  .description("full text across every judgment (NOT res judicata — see `ask`)")
  .option("--standing").option("--court <c>").option("--limit <n>")
  .action(async (q: string, o: any) => {
    const { searchPrecedents } = await import("./court/search.js");
    const hits = searchPrecedents(q, {
      standingOnly: !!o.standing, court: o.court, limit: o.limit ? Number(o.limit) : undefined
    });
    for (const h of hits) {
      const mark = h.ruling.status.startsWith("standing") ? "" : `  [${h.ruling.status}]`;
      say(`${h.ruling.citation}  ${h.ruling.court}  ${h.ruling.questionKey}${mark}`);
      say(`    ${h.ruling.question}`);
      for (const s of h.snippets) say(`    ${s.field}: ${s.text}`);
      say("");
    }
    say(`${hits.length} ruling${hits.length === 1 ? "" : "s"} matched.`);
    finish("search", { result: { query: q, hits } });
  });

program.command("docket")
  .description("every ruling on the record")
  .option("--grep <g>")
  .action(async (o: any) => {
    const { readIndex } = await import("./court/store.js");
    const rows = readIndex().filter(r => !o.grep || `${r.citation} ${r.court} ${r.questionKey}`.includes(o.grep));
    for (const r of rows) say(`${r.citation}  ${r.court}  ${r.questionKey}`);
    finish("docket", { result: { rulings: rows } });
  });

// ---------------------------------------------------------------- the book

program.command("book")
  .description("the statute book in force")
  .action(async () => {
    const { readBook, citeOf, isSuperseded } = await import("./kernel/book.js");
    const entries = readBook();
    for (const e of entries) {
      const rule = e.rule.type === "free" ? "free" : `${e.rule.type} ${(e.rule as any).scope}`;
      const superseded = isSuperseded(entries, e);
      say(`${citeOf(e)}  ${e.kind}  ${rule}  ${e.entrenched ? "ENTRENCHED" : ""}  ${superseded ? "superseded" : "standing"}  — ${e.title}`);
    }
    finish("book", { result: entries });
  });

program.command("gate")
  .description("evaluate a change against the book; exit 6 on denial, each denial naming its law")
  .option("--staged", "judge the staged change")
  .option("--range <base..head>", "judge everything between two commits, e.g. what a push adds")
  .option("--paths <p>", "judge a comma-separated list of paths").option("--records <n>")
  .action(async (o: any) => { try {
    const { stagedFacts, rangeFacts, evaluateGate, ledgerRegression, unstagedLaw, hasHead } = await import("./kernel/gate.js");
    let facts;
    // Art. 5 between commits, for the two modes that have a "before": see ledgerRegression.
    const appendOnly = async (base: string, head: string) => {
      const why = await ledgerRegression(base, head);
      if (!why) return;
      const cite = { citation: "Charter Art. 5", title: "Permanence and supersession",
        summary: "The book is append-only. Law changes by enacting a superseding instrument, never by editing or removing one." };
      warn(`DENY (ledger) — ${why}.`);
      warn(`  ${cite.citation} — ${cite.title}: ${cite.summary}`);
      finish("gate", { exitCode: 6, result: { allow: false, via: "ledger", cites: [cite] } });
    };
    if (o.staged) {
      facts = await stagedFacts();
      if (await hasHead()) await appendOnly("HEAD", "");
      // The facts come from the index, so the law must too: see unstagedLaw.
      const why = await unstagedLaw();
      if (why) die(Object.assign(new Error(`this commit would be judged by law it does not carry: ${why}`), { code: 1 }));
    }
    else if (o.range) {
      // Two dots exactly: `a...b` means the merge base in git and is not what is judged here.
      const [base, head, ...rest] = String(o.range).split("..");
      if (!base || !head || rest.length || head.startsWith("."))
        die(new Error(`--range wants <base>..<head>, got ${JSON.stringify(o.range)}`));
      facts = await rangeFacts(base, head);
      await appendOnly(base, head);
    }
    else if (o.paths) {
      const paths = String(o.paths).split(",");
      facts = { pathsChanged: paths, recordsAdded: o.records !== undefined ? Number(o.records) : paths.filter(p => p.startsWith("record/")).length };
    } else die(new Error("--staged, --range or --paths required"));
    const v = await evaluateGate(facts!);
    if (v.allow) { say(`ALLOW (${v.via})`); finish("gate", { result: { allow: true, via: v.via, cites: [] } }); }
    warn(`DENY (${v.via}) — the following instruments forbid this change:`);
    for (const c of v.cites) warn(`  ${c.citation} — ${c.title}: ${c.summary}`);
    finish("gate", { exitCode: 6, result: { allow: false, via: v.via, cites: v.cites } });
  } catch (e) { die(e); } });

program.command("doctor").action(async () => {
  const { leanAvailable } = await import("./lean/runner.js");
  const lean = await leanAvailable();
  say(`root        : ${root()}`);
  say(`lean        : ${lean ? "available" : "UNAVAILABLE — gate, rule and appeal fail closed"}`);
  say(`kernel dep  : ${R("lean", "lake-manifest.json")}`);
  // Two things nothing else will tell you. A clone has no hook until gate/install.sh is run,
  // and then every commit goes ungated without a word; and generated Lean that has drifted
  // from the ledger means a hand edit or an interrupted enactment.
  const { execa } = await import("execa");
  const hp = await execa("git", ["rev-parse", "--git-path", "hooks/pre-commit"], { cwd: root(), reject: false });
  const hookFile = hp.exitCode === 0 ? path.resolve(root(), String(hp.stdout).trim()) : null;
  const hook = !!hookFile && fs.existsSync(hookFile) && fs.readFileSync(hookFile, "utf8").includes("gate --staged");
  say(`commit hook : ${hook ? "installed" : "NOT INSTALLED — commits here are not gated (run gate/install.sh)"}`);
  let drift: string | null = null;
  if (bookExists()) drift = (await import("./kernel/gate.js")).bookDrift();
  say(`book        : ${!bookExists() ? "none" : drift ? "OUT OF STEP — " + drift : "generated Lean matches the ledger"}`);
  finish("doctor", { result: { root: root(), lean, hook, drift } });
});

program.parseAsync().catch(die);
