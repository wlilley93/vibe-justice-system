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
 * Exit codes: 0 ok · 4 lean · 5 provider · 6 denial · 7 needs evidence · 8 pending · 1 error.
 */
import { Command } from "commander";
import path from "node:path";
import { R, root, setRoot, resolveRoot, invocationCwd } from "./paths.js";
import { setOutMode, say, warn, finish, fail } from "./out.js";
import { withLock } from "./lock.js";
import fs from 'node:fs';
import { recoverFilings } from './court/transaction.js';

const program = new Command().name("vjs")
  .description("The court: precedent, rulings, appeals and res judicata over a proved statute book.");

const die = (e: any): never => fail("vjs", e);

program
  .option("--root <path>", "jurisdiction root (default: $VJS_ROOT, else nearest ancestor with vjs.config.json)")
  .option("--config <path>", "path to vjs.config.json")
  .option("--provider <p>", "llm provider: cli | api | mock")
  .option("--wait <seconds>", "wait for the jurisdiction lock instead of failing fast", "0")
  .option("--json", "emit one machine-readable envelope on stdout")
  .option("--jurisdiction <key>", "jurisdiction of a multi-jurisdiction court (e.g. P-DEL-3, ORG, LXB, or a citation code)");

program.hook("preSubcommand", (cmd) => {
  const o = cmd.opts();
  if (o.config) process.env.VJS_CONFIG = path.resolve(invocationCwd, o.config);
  if (o.provider) process.env.VJS_PROVIDER = o.provider;
  if (o.json) setOutMode("json");
  setRoot(resolveRoot(o.root));
  if (o.jurisdiction) process.env.VJS_JURISDICTION = String(o.jurisdiction).toUpperCase();
});

/** A linked jurisdiction (e.g. LXB) is another court's record, read only through that court's own wrapper. */
async function linked(): Promise<{ key: string; wrapper: string } | null> {
  const { jurisdiction } = await import("./jurisdiction.js");
  const j = process.env.VJS_JURISDICTION ? jurisdiction(process.env.VJS_JURISDICTION) : null;
  return j?.linked ? { key: j.key, wrapper: j.linked.wrapper.replace(/^~(?=\/)/, process.env.HOME ?? "") } : null;
}
async function readLinked(args: string[]): Promise<any> {
  const l = (await linked())!;
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(l.wrapper, ["--json", ...args], { encoding: "utf8", timeout: 120000 });
  try { return JSON.parse(r.stdout); } catch { throw new Error(`Linked jurisdiction ${l.key} did not answer: ${(r.stderr || r.stdout || "").slice(0, 300)}`); }
}
/** Citation codes visible from the selected jurisdiction: its own series, the organisation's and the Supreme Court's. */
async function seriesFilter(): Promise<((citation: string) => boolean) | null> {
  const { registry, jurisdiction } = await import("./jurisdiction.js");
  const reg = registry(); if (!reg || !process.env.VJS_JURISDICTION) return null;
  const j = jurisdiction(process.env.VJS_JURISDICTION)!;
  const codes = new Set([j.code, reg.jurisdictions[reg.orgKey]?.code, reg.supremeCode].filter(Boolean));
  return (c: string) => codes.has(c.match(/^\[\d+\]\s+(\S+)\s+\d+$/)?.[1] ?? "");
}

const mutating = <A extends unknown[]>(name: string, fn: (...a: A) => Promise<void> | void) =>
  async (...a: A) => {
    const waitMs = Number(program.opts().wait ?? 0) * 1000;
    try { await withLock(name, async () => { recoverFilings(); await fn(...a); }, { waitMs }); }
    catch (e) { die(e); }
  };

// ---------------------------------------------------------------- the record

program.command("ask <key>")
  .description("has this question been decided? (exact key — this is res judicata, not search)")
  .action(async (key: string) => {
    if (await linked()) {
      const env = await readLinked(["ask", key]);
      const r = env?.result?.standing ?? null;
      say(r ? `${r.citation}  ${r.court}  ${r.status}  (linked jurisdiction, read-only)` : `open: no standing ruling on ${key}`);
      finish("ask", { result: { key, standing: r, linked: (await linked())!.key } });
    }
    const { lookup } = await import("./court/store.js");
    const r = lookup(key);
    if (!r) { say(`open: no standing ruling on ${key}`); finish("ask", { result: { key, standing: null } }); }
    say(`${r.citation}  ${r.court}  ${r.status}`);
    say(`  ${r.question}`);
    say(`  ${r.ruling}`);
    finish("ask", { result: { key, standing: r } });
  });

program.command("rule [key]")
  .description("put a question to the bench and file the ruling")
  .option("--question <q>", "the question, in words")
  .option("--facts <f>", "the facts the ruling is about")
  .option("--case <file>", "structured CasePacket JSON (key is derived when omitted)")
  .option("--matter <m>", "what this question arose from", "adhoc")
  .option("--court <c>", "first-instance | appeals-court | supreme-court", "first-instance")
  .action(mutating("rule", async (key: string | undefined, o: any) => {
    if(o.case&&(o.question!==undefined||o.facts!==undefined))throw new Error('Use --case or --question/--facts, not both');
    if(!o.case&&(!key||o.question===undefined||o.facts===undefined))throw new Error('Legacy rule requires key, --question and --facts');
    if(!['first-instance','appeals-court','supreme-court'].includes(o.court))throw new Error('Unknown court');
    const { adjudicate }=await import('./adjudication/coordinator.js');
    const packet=o.case?JSON.parse(fs.readFileSync(path.resolve(invocationCwd,o.case),'utf8')):{schemaVersion:1,question:o.question,facts:[o.facts],matter:o.matter};
    const deps:import('./adjudication/coordinator.js').CoordinatorDeps={};
    if(o.court!=='first-instance'){
      const {loadConfig}=await import('./llm/provider.js');
      const {fileRuling}=await import('./court/store.js');
      const {kernelAllocator}=await import('./kernel/bridge.js');
      deps.config={...loadConfig(),jev:undefined};
      deps.file=async(k,p,input)=>fileRuling(await kernelAllocator(),o.court,k,p.matter,input);
    }
    const result=await adjudicate(packet,key,deps,!o.case);
    if(result.status==='resolved')say(`${(result.ruling as any).citation} ${result.method}`);
    else if(result.status==='instrument_required')say(result.status,result.reason);
    else say(result.status,result.status==='pending'?result.reason:result.missing.join(', '));
    finish('rule',{subject:result.key,status:result.status,exitCode:result.status==='needs_evidence'?7:result.status==='pending'?8:result.status==='instrument_required'?9:0,
      result:{...result,reused:result.status==='resolved'&&result.method==='precedent'}});
  }));

program.command("record <key>")
  .description("enter a recorded decision (filed with court-file, not heard by the bench) on the docket, in the jurisdiction's series")
  .requiredOption("--question <q>").requiredOption("--decision <d>")
  .option("--ruled-by <r>", "who decided", "Court").option("--readable <path>", "readable judgment path").option("--matter <m>", "Linear issue or matter", "recorded")
  .action(mutating("record", async (key: string, o: any) => {
    if (await linked()) throw new Error("A linked jurisdiction is read-only here");
    const { fileRuling, lookup, interimAllocator } = await import("./court/store.js");
    const { loadConfig } = await import("./llm/provider.js");
    const prior = lookup(key);
    if (prior) { say(`${prior.citation} already standing on ${key}`); finish("record", { subject: key, result: { citation: prior.citation, reused: true, standing: prior } }); }
    const will = /\bWill\b/.test(o.ruledBy);
    const { recordedOpinion } = await import("./court/recorded.js");
    const op = recordedOpinion(o.decision, o.ruledBy);
    const r = await fileRuling(interimAllocator(loadConfig().citationCourtCode), "recorded", key, o.matter, {
      question: o.question, facts: `Recorded decision filed with court-file${o.readable ? ': ' + o.readable : ''}.\n\nFull decision as filed:\n${o.decision}`,
      ruling: op.ruling, reasoning: op.reasoning, lawApplied: [],
      execution: { method: will ? "recorded-will" : "recorded", verified: false } });
    say(r.citation);
    finish("record", { subject: key, result: { citation: r.citation, file: r.file } });
  }));

program.command("supersede <citation>")
  .description("record that a later ruling supersedes this one, in full or (with --part) in part; a part-superseded ruling stays standing")
  .requiredOption("--by <citation>", "the later ruling").option("--part <text>", "the part superseded (one line)")
  .action(mutating("supersede", async (cit: string, o: any) => {
    if (await linked()) throw new Error("A linked jurisdiction is read-only here");
    const { markSuperseded } = await import("./court/store.js");
    const r = markSuperseded(cit, o.by, o.part);
    say(`${cit} ${o.part ? "superseded in part" : "superseded"} by ${o.by}${r.changed ? "" : " (already recorded)"}`);
    finish("supersede", { subject: cit, result: { citation: cit, by: o.by, part: o.part ?? null, changed: r.changed } });
  }));

program.command("appeal <citation>")
  .description("challenge a standing ruling; three benches and a synthesis")
  .requiredOption("--grounds <g>")
  .option("--supreme", "further appeal from the Court of Appeal to the Supreme Court (five judges; binds every jurisdiction)")
  .action(mutating("appeal", async (cit: string, o: any) => {
    if (await linked()) throw new Error("A linked jurisdiction is read-only here: appeal through its own court");
    const { runAppeal } = await import("./appeal.js");
    try {
      const result=await runAppeal(cit, o.grounds, { supreme: !!o.supreme });
      finish("appeal", { result });
    } catch(error) {
      if((error as any)?.code!==8)throw error;
      const reason=error instanceof Error?error.message:'Appeal remains pending';
      say('pending',reason);
      finish('appeal',{subject:cit,status:'pending',exitCode:8,result:{status:'pending',citation:cit,verified:false,reason}});
    }
  }));

// ---------------------------------------------------------------- hearings (Jellytot)

const hear = program.command("hear").description("hold a hearing: settled-check first, then quick or full route (clerk = Codex session)");
const collect = (v: string, prev: string[]) => [...prev, v];
hear.command("open [key]")
  .description("open a run folder and run the settled-check's exact lookups")
  .option("--question <q>")
  .option("--slug <s>").option("--scope <s>").option("--linear <id>").option("--route <r>", "requested route (quick|full)")
  .option("--plan <file>", "plan file for the settled-check", collect, [])
  .option("--acceptance <file>", "acceptance-criteria file for the settled-check", collect, [])
  .option("--ask-key <key>", "exact vjs ask key for the settled-check", collect, [])
  .option("--evidence <e>", "evidence file or note", collect, [])
  .option("--test", "test/smoke hearing: run folder under court/runs/_tests/")
  .option("--tier <t>", "first (default) | appeal (Court of Appeal) | supreme (Supreme Court)")
  .option("--appeal-of <citation>", "ruling appealed (appeal and supreme tiers)")
  .option("--grounds <g>", "grounds of appeal")
  .option("--window <name>", "tmux window of the clerk session (court-hear sets it)")
  .action(mutating("hear", async (key: string | undefined, o: any) => {
    const { hearOpen } = await import("./hear.js");
    const h = hearOpen(key, { question: o.question, slug: o.slug, scope: o.scope, plan: o.plan, acceptance: o.acceptance, askKey: o.askKey, evidence: o.evidence, linear: o.linear, route: o.route, test: !!o.test, tier: o.tier, appealOf: o.appealOf, grounds: o.grounds, window: o.window });
    say(`${h.status}  ${h.runDir}`); if (h.settled) say(`settled: ${h.settled.pointer}`);
    finish("hear", { subject: h.key, status: h.status, result: h });
  }));
hear.command("settle")
  .description("record that the plan, acceptance criteria or a ruling already answers it (no hearing)")
  .requiredOption("--run <dir>").requiredOption("--source <s>", "plan | acceptance | ruling")
  .requiredOption("--pointer <p>").requiredOption("--reason <r>")
  .action(mutating("hear", async (o: any) => {
    const { hearSettle } = await import("./hear.js");
    const h = hearSettle(o.run, o); say(`settled: ${h.settled!.pointer}`);
    finish("hear", { subject: h.key, status: h.status, result: h });
  }));
hear.command("run")
  .description("hold the hearing on the clerk's brief and file the ruling")
  .requiredOption("--run <dir>").requiredOption("--route <r>", "quick | full | appeal | supreme").requiredOption("--reason <r>")
  .option("--brief <file>", "clerk brief (default <run>/brief.md)")
  .action(mutating("hear", async (o: any) => {
    const { hearRun } = await import("./hear.js");
    const h = await hearRun(o.run, o); say(`${h.citation}  ${h.readable ?? h.judgment}`);
    finish("hear", { subject: h.key, status: h.status, result: h });
  }));
hear.command("status")
  .requiredOption("--run <dir>")
  .action(async (o: any) => { const { readHearing } = await import("./hear.js"); const h = readHearing(o.run); say(h.status); finish("hear", { subject: h.key, status: h.status, result: h }); });
hear.command("criteria").description("print the route criteria").action(async () => { const { ROUTE_CRITERIA } = await import("./hear.js"); say(ROUTE_CRITERIA); finish("hear", { result: ROUTE_CRITERIA }); });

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
    if (await linked()) { const env = await readLinked(["docket", ...(o.grep ? ["--grep", o.grep] : [])]); const rows = env?.result?.rulings ?? [];
      for (const r of rows) say(`${r.citation}  ${r.court}  ${r.questionKey}`); finish("docket", { result: { rulings: rows, linked: true } }); }
    const { readIndex } = await import("./court/store.js");
    const sf = await seriesFilter();
    const rows = readIndex().filter(r => (!sf || sf(r.citation)) && (!o.grep || `${r.citation} ${r.court} ${r.questionKey}`.includes(o.grep)));
    for (const r of rows) say(`${r.citation}  ${r.court}  ${r.questionKey}`);
    finish("docket", { result: { rulings: rows } });
  });

// ---------------------------------------------------------------- the book

program.command("book")
  .description("the statute book in force")
  .action(async () => {
    if (await linked()) { const env = await readLinked(["book"]); const entries = env?.result ?? [];
      say(`${entries.length} entries (linked jurisdiction, read-only)`); finish("book", { result: { entries, linked: true } }); }
    const { leanFree } = await import("./kernel/bridge.js");
    if (leanFree()) {
      // Lean-free courts have no statute book: the record is the citator, by series.
      const { readIndex, readJudgment } = await import("./court/store.js");
      const sf = await seriesFilter();
      const rows = readIndex().filter(r => !sf || sf(r.citation)).map(r => ({ ...r, status: readJudgment(r.file)?.status ?? "unknown" }));
      for (const r of rows) say(`${r.citation}  ${r.court}  ${r.status}  — ${r.questionKey}`);
      finish("book", { result: rows });
    }
    const { readBook, citeOf } = await import("./kernel/book.js");
    const entries = readBook();
    for (const e of entries) {
      const rule = e.rule.type === "free" ? "free" : `${e.rule.type} ${(e.rule as any).scope}`;
      const superseded = entries.some(x => (x.supersedes ?? []).some(c => c.year === e.year && c.ordinal === e.ordinal));
      say(`${citeOf(e)}  ${e.kind}  ${rule}  ${e.entrenched ? "ENTRENCHED" : ""}  ${superseded ? "superseded" : "standing"}  — ${e.title}`);
    }
    finish("book", { result: entries });
  });

program.command("gate")
  .description("evaluate a change against the book; exit 6 on denial, each denial naming its law")
  .option("--staged").option("--paths <p>").option("--records <n>")
  .action(async (o: any) => {
    const { stagedFacts, evaluateGate, ledgerRegression, unstagedLaw, hasHead } = await import("./kernel/gate.js");
    let facts;
    if (o.staged) {
      facts = await stagedFacts();
      // Charter Art. 5 between commits: see ledgerRegression. Nothing to compare before the first commit.
      const lost = (await hasHead()) ? await ledgerRegression("HEAD", "") : null;
      if (lost) {
        const cite = { citation: "Charter Art. 5", title: "Permanence and supersession",
          summary: "The book is append-only. Law changes by enacting a superseding instrument, never by editing or removing one." };
        warn(`DENY (ledger) — ${lost}.`);
        warn(`  ${cite.citation} — ${cite.title}: ${cite.summary}`);
        finish("gate", { exitCode: 6, result: { allow: false, via: "ledger", cites: [cite] } });
      }
      // The facts come from the index, so the law must too: see unstagedLaw.
      const why = await unstagedLaw();
      if (why) die(Object.assign(new Error(`this commit would be judged by law it does not carry: ${why}`), { code: 1 }));
    }
    else if (o.paths) {
      const paths = String(o.paths).split(",");
      facts = { pathsChanged: paths, recordsAdded: o.records !== undefined ? Number(o.records) : paths.filter(p => p.startsWith("record/")).length };
    } else die(new Error("--staged or --paths required"));
    const v = await evaluateGate(facts!);
    if (v.allow) { say(`ALLOW (${v.via})`); finish("gate", { result: { allow: true, via: v.via, cites: [] } }); }
    warn(`DENY (${v.via}) — the following instruments forbid this change:`);
    for (const c of v.cites) warn(`  ${c.citation} — ${c.title}: ${c.summary}`);
    finish("gate", { exitCode: 6, result: { allow: false, via: v.via, cites: v.cites } });
  });

const procedures=program.command('procedures').description('Seed, evaluate and autonomously refine bounded Jev procedures');
procedures.command('init').action(mutating('procedures init',async()=>{
  const {initialiseProcedures}=await import('./adjudication/registry.js');
  const result=initialiseProcedures();say('Seeded three inactive procedures');finish('procedures init',{result});
}));
procedures.command('list').action(async()=>{
  const {listProcedures,activeProcedure}=await import('./adjudication/registry.js');
  const {loadConfig}=await import('./llm/provider.js');const cfg=loadConfig();
  const result=listProcedures().map(p=>({...p,active:!!cfg.jev&&activeProcedure(p.family,cfg.jev.policy,cfg.jev.model,cfg.model)?.version===p.version}));
  for(const p of result)say(`${p.id}@${p.version} ${p.active?'ACTIVE':'candidate/shadow'}`);
  finish('procedures list',{result});
});
procedures.command('evaluate <id>').option('--version <n>','candidate version','1')
  .option('--development <n>','independent development cases','120').option('--holdout <n>','held-out cases; default estimated from pilot')
  .option('--threshold <n>','pin the acceptance threshold; the projection is recorded beside it and the pilot and holdout remain decisive')
  .action(mutating('procedures evaluate',async(id:string,o:any)=>{
    const {readProcedure}=await import('./adjudication/registry.js');
    const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();if(!cfg.jev)throw new Error('Configure jev before evaluation');
    const {jevClient}=await import('./adjudication/jev.js');
    const {qualificationWorkflowLocked}=await import('./adjudication/qualificationWorkflow.js');
    const result=await qualificationWorkflowLocked(readProcedure(id,Number(o.version)),jevClient(cfg.jev.model),await getProvider(cfg),cfg,
      {development:Number(o.development),holdout:o.holdout===undefined?undefined:Number(o.holdout),
       threshold:o.threshold===undefined?undefined:Number(o.threshold)});
    say(result.assessment.qualified?'QUALIFIED — activated automatically':'UNQUALIFIED — existing authority unchanged');
    finish('procedures evaluate',{result});
  }));
procedures.command('diagnose <id>').option('--version <n>','candidate version','1')
 .description('Run broader development scenarios; never qualify or activate')
 .action(mutating('procedures diagnose',async(id:string,o:any)=>{
  const {readProcedure}=await import('./adjudication/registry.js');
  const {loadConfig}=await import('./llm/provider.js');const cfg=loadConfig();
  if(!cfg.jev)throw new Error('Configure jev before diagnostics');
  const {jevClient}=await import('./adjudication/jev.js');
  const {runScenarioDiagnostics}=await import('./adjudication/scenarioDiagnostics.js');
  const result=await runScenarioDiagnostics(readProcedure(id,Number(o.version)),jevClient(cfg.jev.model),cfg.jev.policy);
  say('Development diagnostics complete; no qualification or activation');
  finish('procedures diagnose',{result});
 }));
procedures.command('resume <evaluation>').action(mutating('procedures resume',async(id:string)=>{
  const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();if(!cfg.jev)throw new Error('Configure jev before evaluation');
  const {jevClient}=await import('./adjudication/jev.js');
  const {resumeEvaluation}=await import('./adjudication/evaluation.js');
  const {resumeQualificationWorkflowLocked}=await import('./adjudication/qualificationWorkflow.js');
  const result=fs.existsSync(R('.court','evaluations','workflows',id,'manifest.json'))?
    await resumeQualificationWorkflowLocked(id,jevClient(cfg.jev.model),await getProvider(cfg),cfg):
    await resumeEvaluation(id,jevClient(cfg.jev.model),await getProvider(cfg),cfg,message=>warn(message));
  finish('procedures resume',{result});
}));
procedures.command('prepare-split <id>').description('Freeze a timing pilot, or use a completed pilot to size qualification evidence')
 .option('--version <n>','candidate version','1').option('--pilot <evaluation>','completed frame-backed timing pilot')
 .option('--holdout <n>','override pilot-estimated accuracy sample size before execution')
 .action(async(id:string,o:any)=>{
  try{
   const {readProcedure}=await import('./adjudication/registry.js');
   const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();
   const {prepareSplitEvaluation}=await import('./adjudication/splitPreparation.js');
   const result=await prepareSplitEvaluation(readProcedure(id,Number(o.version)),await getProvider(cfg),cfg,
    {pilot:o.pilot,holdout:o.holdout===undefined?undefined:Number(o.holdout),waitMs:Number(program.opts().wait??0)*1000});
   say(`Prepared ${result.purpose}: ${result.holdoutCount} accuracy cases, ${result.latencyCount} paired timing cases`);
   say(`Plan: ${result.planFile}`);say(`Frame: ${result.frameFile}`);finish('procedures prepare-split',{result});
  }catch(e){die(e);}
 });
procedures.command('start-split <id>').description('Collect a frozen split plan and automatically activate passing pilot-backed qualification')
 .option('--version <n>','candidate version','1').requiredOption('--plan <file>','frozen split plan')
 .requiredOption('--frame <file>','reference frame bound by the plan')
 .action(async(id:string,o:any)=>{
  try{
   const {readProcedure}=await import('./adjudication/registry.js');
   const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();
   if(!cfg.jev)throw new Error('Configure jev before evaluation');
   const {jevClient}=await import('./adjudication/jev.js');
   const {startSplitEvaluation}=await import('./adjudication/splitRunner.js');
   const plan=JSON.parse(fs.readFileSync(path.resolve(invocationCwd,o.plan),'utf8'));
   const frame=JSON.parse(fs.readFileSync(path.resolve(invocationCwd,o.frame),'utf8'));
   const result=await startSplitEvaluation(plan,frame,readProcedure(id,Number(o.version)),jevClient(cfg.jev.model),await getProvider(cfg),cfg,
    {waitMs:Number(program.opts().wait??0)*1000});
   say(result.qualification?.qualified?'QUALIFIED — activated automatically':result.qualification?'UNQUALIFIED — existing authority unchanged':'Timing/development evidence collected; no activation');finish('procedures start-split',{result});
  }catch(e){die(e);}
 });
procedures.command('resume-split <evaluation>').description('Resume frozen split evidence and complete automatic qualification')
 .action(async(id:string)=>{
  try{
   if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Invalid split evaluation ID');
   const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();
   if(!cfg.jev)throw new Error('Configure jev before evaluation');
   const {jevClient}=await import('./adjudication/jev.js');
   const {resumeSplitEvaluation}=await import('./adjudication/splitRunner.js');
   const result=await resumeSplitEvaluation(id,jevClient(cfg.jev.model),await getProvider(cfg),cfg,{waitMs:Number(program.opts().wait??0)*1000});
   say(result.qualification?.qualified?'QUALIFIED — activated automatically':result.qualification?'UNQUALIFIED — existing authority unchanged':'Timing/development evidence collected; no activation');finish('procedures resume-split',{result});
  }catch(e){die(e);}
 });
procedures.command('refine-diagnostic <id>').description('Propose an inactive revision from validated development diagnostics')
 .option('--version <n>','source version','1').requiredOption('--diagnostic <uuid>','completed diagnostic ID')
 .action(mutating('procedures refine-diagnostic',async(id:string,o:any)=>{
  const {readProcedure}=await import('./adjudication/registry.js');
  const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();
  const {refineDiagnostic}=await import('./adjudication/diagnosticRefinement.js');
  const result=await refineDiagnostic(readProcedure(id,Number(o.version)),o.diagnostic,await getProvider(cfg));
  say(result.status==='candidate'?'Candidate saved; fresh evaluation required':'No diagnostic disagreements to refine');
  finish('procedures refine-diagnostic',{result});
 }));
procedures.command('refine <id>').option('--version <n>','source version','1').requiredOption('--case <file>','case prompting refinement')
  .option('--development <n>','independent development cases','120').option('--holdout <n>','held-out cases; default estimated from pilot')
  .action(mutating('procedures refine',async(id:string,o:any)=>{
    const {readProcedure}=await import('./adjudication/registry.js');const {CasePacketSchema}=await import('./adjudication/types.js');
    const {loadConfig,getProvider}=await import('./llm/provider.js');const cfg=loadConfig();if(!cfg.jev)throw new Error('Configure jev before refinement');
    const provider=await getProvider(cfg),packet=CasePacketSchema.parse(JSON.parse(fs.readFileSync(path.resolve(invocationCwd,o.case),'utf8')));
    const {proposeRefinement}=await import('./adjudication/refine.js');
    const candidate=await proposeRefinement(readProcedure(id,Number(o.version)),packet,provider);
    const {qualificationWorkflowLocked}=await import('./adjudication/qualificationWorkflow.js');const {jevClient}=await import('./adjudication/jev.js');
    const result=await qualificationWorkflowLocked(candidate,jevClient(cfg.jev.model),provider,cfg,{development:Number(o.development),holdout:o.holdout===undefined?undefined:Number(o.holdout)});
    finish('procedures refine',{result});
  }));
procedures.command('sentinels <id>').option('--version <n>','procedure version','1')
  .action(mutating('procedures sentinels',async(id:string,o:any)=>{
    const {readProcedure}=await import('./adjudication/registry.js');const {loadConfig}=await import('./llm/provider.js');const cfg=loadConfig();if(!cfg.jev)throw new Error('Configure jev first');
    const {checkSentinels}=await import('./adjudication/evaluation.js');const {jevClient}=await import('./adjudication/jev.js');
    const result=await checkSentinels(readProcedure(id,Number(o.version)),jevClient(cfg.jev.model),cfg.jev.policy);
    finish('procedures sentinels',{result,status:result.passed?'passed':'suspended'});
  }));
procedures.command('replay <trace>').requiredOption('--id <id>','procedure ID').option('--version <n>','procedure version','1')
  .action(async(file:string,o:any)=>{
    const {readProcedure}=await import('./adjudication/registry.js');const {replayTrace}=await import('./adjudication/replay.js');
    const result=await replayTrace(JSON.parse(fs.readFileSync(path.resolve(invocationCwd,file),'utf8')),readProcedure(o.id,Number(o.version)));
    finish('procedures replay',{result});
  });

const law=program.command('law').description('Enact instruments (statutes and notes): law that is not a ruling');
law.command('enact <file>').description('Validate and enact an instrument through the kernel; refuses unfalsifiable law')
 .option('--confirm <digest>','confirm consequential law: the digest a first call prints for exactly this instrument')
 .action(mutating('law enact',async(file:string,o:{confirm?:string})=>{ 
  const {enactInstrument}=await import('./kernel/instrument.js');
  const result=await enactInstrument(JSON.parse(fs.readFileSync(path.resolve(invocationCwd,file),'utf8')),{confirm:o.confirm});
  say('Enacted '+result.citation);finish('law enact',{result});
 }));

program.command("doctor").action(async () => {
  const { leanAvailable } = await import("./lean/runner.js");
  const lean = await leanAvailable();
  say(`root        : ${root()}`);
  say(`lean        : ${lean ? "available" : "UNAVAILABLE — new rulings remain pending"}`);
  say(`kernel dep  : ${R("lean", "lake-manifest.json")}`);
  // Generated Lean that has drifted from the ledger means a hand edit or an interrupted
  // enactment, and the gate refuses to judge by it. Say so here, before a commit finds out.
  let drift: string | null = null;
  if (fs.existsSync(R(".justice", "book.json"))) {
    const { bookDrift } = await import("./kernel/gate.js");
    try { drift = bookDrift(); } catch (e) { drift = e instanceof Error ? e.message : String(e); }
    say(`book        : ${drift ? `DRIFT — ${drift}` : "the generated Lean is what the ledger renders"}`);
  }
  finish("doctor", { result: { root: root(), lean, bookDrift: drift } });
});

program.parseAsync().catch(die);
