// Jellytot: `vjs hear` — the hearing in front of the bench (Will, 6 Oct 2026).
//
//   open    run folder, case.md, exact `ask` settled-check, settled-check.md, clerk-prompt.md
//   settle  the clerk found the plan, acceptance criteria or a ruling already answers it
//   run     quick (VJS first instance) or full (claimant/defendant/rebuttals + 3-judge panel),
//           filed through the VJS store with this jurisdiction's citation
//
// Step 0 is always the settled-check: the court covers only decisions not already settled
// by the plan, the acceptance criteria or an existing ruling. The clerk is the visible Codex
// session that drives these verbs; every other role is a worker of that session (Sol via
// agent-dispatch for non-Lexby scopes), started in the scope root, writing into the run folder.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {z} from 'zod';
import {R, root, invocationCwd, justice} from './paths.js';
import {lookup, readIndex} from './court/store.js';
import {loadConfig, getProvider, type Config} from './llm/provider.js';
import {completeJson} from './llm/json.js';
import {renderPrompt} from './prompts.js';
import {OPINION_WORD_LIMIT, opinionRepairMessage, opinionWordCount} from './court/opinion.js';
import {jurisdiction, registry, jurisdictionOfCitation} from './jurisdiction.js';

export const ROUTE_CRITERIA = `Route selection criteria (Will, 6 Oct 2026 14:16). The court covers every decision
not already settled by the plan or the acceptance criteria.

STEP 0: SETTLED-CHECK (always first, even when a route is requested):
- If the plan, the acceptance criteria, or an existing ruling (\`vjs ask\` / filed judgment)
  already answers the question, the clerk records "settled" with a pointer
  (file + section, or citation) and NO hearing is held. Nothing is filed as a new judgment.
- Only unsettled decisions go on to QUICK or FULL below.

QUICK (one judge: the VJS first-instance bench on the clerk's brief; no adversarial submissions):
- Trivial, reversible, or uncontested
- No cross-project or org-level policy change
- No client data / client-facing copy / spend / L0 touch

FULL (claimant + defendant submissions and rebuttals; 3-judge panel; majority; dissent recorded):
- Contested, or a party asks for a full hearing
- Costly to reverse
- Cross-project or organisation-wide
- Touches client data handling, or anything near reserved matters (the court still cannot decide
  reserved matters: client-facing copy, spend, L0 — escalate those to Will via Head of Delivery)
`;

type Tier = 'first' | 'appeal' | 'supreme';
interface Hearing {
  /** scope = the jurisdiction (first instance) or the affected jurisdiction (appellate). */
  version: 1; scope: string; tier?: Tier; folder?: string; appealOf?: string; grounds?: string; key: string; question: string; slug: string; linear: string | null;
  plan: string[]; acceptance: string[]; askKeys: string[]; evidence: string[]; requestedRoute: string | null;
  runDir: string; root: string; createdAt: string; status: 'open' | 'settled' | 'heard' | 'failed';
  settled?: {source: string; pointer: string; reason: string; by: 'ask' | 'clerk'};
  route?: {route: 'quick' | 'full' | 'appeal' | 'supreme'; reason: string};
  outcome?: {upheld: boolean; replacement?: string};
  citation?: string; judgment?: string; readable?: string | null; tmuxWindow?: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const hm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const slugify = (s: string, n = 40) => (s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, n).replace(/-$/, '') || 'hearing');
const abs = (p: string) => path.resolve(invocationCwd, p.replace(/^~(?=$|\/)/, os.homedir()));
const write = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, s.endsWith('\n') ? s : s + '\n'); };
const readMaybe = (p: string, limit = 8000) => fs.existsSync(p) ? fs.readFileSync(p, 'utf8').slice(0, limit) : '';
const scopeOf = () => jurisdiction()?.key ?? loadConfig().jellytot?.scope ?? path.basename(root());
/** The jurisdiction's project folder (judgments/, ledger view, court/runs); the court root for ORG. */
const folderOf = (key: string) => jurisdiction(key)?.folder ?? root();
const tierOf = (h: Hearing): Tier => h.tier ?? 'first';
/** Where the clerk session and the court roles start: the project folder at first instance, the court root on appeal. */
export const sessionDir = (h: Hearing) => tierOf(h) === 'first' ? (h.folder ?? h.root) : h.root;
const stateFile = (dir: string) => path.join(dir, 'hearing.json');
export function readHearing(dir: string): Hearing {
  const f = stateFile(abs(dir));
  if (!fs.existsSync(f)) throw Object.assign(new Error('Not a hearing run folder (no hearing.json): ' + dir), {code: 1});
  const h = JSON.parse(fs.readFileSync(f, 'utf8')) as Hearing;
  if (path.resolve(h.root) !== path.resolve(root())) throw new Error(`Run folder belongs to ${h.root}, not this jurisdiction ${root()}`);
  return h;
}
const saveHearing = (h: Hearing) => write(stateFile(h.runDir), JSON.stringify(h, null, 2));

function appendLedgerAt(dir: string, title: string, row: string) {
  const f = path.join(dir, 'ledger', 'INDEX.md');
  if (!fs.existsSync(f)) write(f, `# Decision ledger — ${title}\n\n| Date | Id / path | Question / decision | Linear | Status |\n|---|---|---|---|---|\n`);
  let t = fs.readFileSync(f, 'utf8'); if (!t.endsWith('\n')) t += '\n';
  fs.writeFileSync(f, t + row + '\n');
}
/** Master ledger at the court root; the jurisdiction's folder keeps its own view. */
function appendLedger(row: string, h?: Hearing) {
  const folder = h ? (h.folder ?? h.root) : root();
  appendLedgerAt(root(), 'Jellytot court (master)', folder === root() ? row : row.replace(/^\| ([^|]+) \| /, `| $1 | [${h!.scope}] `));
  if (folder !== root()) appendLedgerAt(folder, h!.scope, row);
}
function appendJournal(entry: string) {
  const f = R('journal', `${today()}.md`);
  if (!fs.existsSync(f)) write(f, `# ${today()}\n`);
  fs.appendFileSync(f, '\n' + entry.trim() + '\n');
}
const cell = (s: string, n: number) => s.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, n);

const TIER_NAME: Record<Tier, string> = {first: 'first instance', appeal: 'Court of Appeal', supreme: 'Supreme Court'};
function clerkPrompt(h: Hearing): string {
  const tier = tierOf(h);
  const vjs = `${path.join(os.homedir(), ".local/bin/vjs")} --root '${h.root}' --jurisdiction ${h.scope} --json --wait 300 hear`;
  const clerkMd = path.join(os.homedir(), 'Projects/Jellytot/skills/operating-system/L3-workers/court/clerk.md');
  const where = tier === 'first'
    ? `jurisdiction ${h.scope} of the Jellytot court (court root ${h.root})`
    : `${TIER_NAME[tier]} of the Jellytot court (court root ${h.root}), hearing an appeal from jurisdiction ${h.scope}`;
  const rules = `## Rules
- You prepare and run the hearing; you never decide the case yourself.
- Write only ${h.runDir}/brief.md. Change no other file; do not commit.
- Start no agents, sub-agents or dispatches yourself. The only workers are the configured court roles
  that \`vjs hear run\` starts (one level; they cannot start workers of their own).
- Client-facing copy, spend and L0 matters are reserved to Will: if the question is one,
  write ${h.runDir}/ESCALATE.md (one paragraph why), skip to the last step.
- Run every command below from your project folder, with a command timeout of at least
  1800000 ms (a hearing takes several minutes).`;
  const head = `# System Prompt

## Role
You are the clerk of the ${where} (Vibe Justice System) for one hearing.
You run as a Codex session in tmux window ${h.tmuxWindow ?? `court-${h.scope}-${h.slug}`} of session jellytot.
Your project folder (Codex -C and working directory) is:
${sessionDir(h)}

## Read first
1. ${clerkMd}
2. ${h.runDir}/case.md
${tier === 'first' ? `3. ${h.runDir}/settled-check.md\n` : ''}
${rules}
`;
  if (tier !== 'first') return head + `
# Request
1. Write ${h.runDir}/brief.md (under 400 words): ## Ruling appealed (${h.appealOf}) /
   ## Grounds / ## What the ${TIER_NAME[tier]} must decide / ## Reserved matters check (none | escalate)
2. Run:
   ${vjs} run --run '${h.runDir}' --route ${tier} --reason "<one sentence: why this appeal is properly before the ${TIER_NAME[tier]}>"
3. Run: touch '${h.runDir}/CLERK_DONE'
   Then reply with three lines: outcome (upheld / overturned with new citation / escalated), tier, judgment path.
`;
  return head + `
${ROUTE_CRITERIA}
# Request
1. Settled-check (always first). Decide from settled-check.md whether the plan, the
   acceptance criteria or an existing ruling ALREADY answers the question. Merely related is
   not settled; if in doubt it is not settled. If settled, run:
   ${vjs} settle --run '${h.runDir}' --source <plan|acceptance|ruling> --pointer "<file and section, or citation/judgment path>" --reason "<one sentence>"
   then go to step 4.
2. Otherwise write ${h.runDir}/brief.md (under 400 words) with these sections:
   ## Issue / ## Material facts / ## Claimant's position / ## Defendant's position /
   ## What a ruling should settle / ## Reserved matters check (none | escalate)
3. Choose the route by the criteria above${h.requestedRoute ? ` (the filer asked for ${h.requestedRoute}: use it unless the criteria forbid it, and say so in the reason)` : ''} and run:
   ${vjs} run --run '${h.runDir}' --route <quick|full> --reason "<one sentence naming the criteria>"
4. Run: touch '${h.runDir}/CLERK_DONE'
   Then reply with three lines: outcome (settled / ruling citation / escalated), route, judgment path.
`;
}

/** Court of Appeal / Supreme Court: Jellytot-level benches; run folders under the court root. */
function appealOpen(tier: Tier, o: OpenOpts): Hearing {
  if (!o.appealOf) throw new Error('--appeal-of <citation> is required for an appeal');
  if (!o.grounds?.trim()) throw new Error('--grounds is required for an appeal');
  const row = readIndex().find(r => r.citation === o.appealOf);
  if (!row) throw new Error('citation not found in citator: ' + o.appealOf);
  const scope = jurisdictionOfCitation(o.appealOf) ?? o.scope ?? scopeOf();
  const slug = o.slug ? slugify(o.slug) : slugify(`${o.appealOf.replace(/^\[\d+\]\s+/, '')} appeal`);
  const base = path.join(root(), 'court', 'runs', tier === 'appeal' ? 'appeals' : 'supreme', ...(o.test ? ['_tests'] : []));
  let runDir = path.join(base, `${today()}-${slug}`);
  for (let n = 2; fs.existsSync(runDir); n++) runDir = path.join(base, `${today()}-${slug}-${n}`);
  fs.mkdirSync(path.join(runDir, 'roles'), {recursive: true});
  const question = o.question?.trim() || `Appeal of ${o.appealOf} (${row.questionKey})`;
  const h: Hearing = {version: 1, scope, tier, folder: folderOf(scope), appealOf: o.appealOf, grounds: o.grounds.trim(), key: row.questionKey,
    question, slug, linear: o.linear ?? null, plan: [], acceptance: [], askKeys: [], evidence: o.evidence ?? [], requestedRoute: tier,
    runDir, root: root(), createdAt: new Date().toISOString(), status: 'open', tmuxWindow: o.window ?? `court-${tier === 'appeal' ? 'CA' : 'SC'}-${slug}`};
  const j = lookup(row.questionKey);
  write(path.join(runDir, 'case.md'), `# ${TIER_NAME[tier]} — appeal of ${o.appealOf}

- **Date:** ${today()}
- **From jurisdiction:** ${scope}
- **Ruling appealed:** ${o.appealOf} (\`.justice/${row.file}\`, ${row.court})
- **Question key:** \`${row.questionKey}\`
- **Linear:** ${h.linear ?? '—'}
- **Run:** \`${runDir}\`

## Grounds
${h.grounds}

## The ruling appealed
${j && j.citation === o.appealOf ? `**Question:** ${j.question}\n\n**Ruling:** ${j.ruling}\n\n**Reasoning:** ${j.reasoning}` : '_See the judgment file._'}`);
  saveHearing(h);
  write(path.join(runDir, 'clerk-prompt.md'), clerkPrompt(h));
  return h;
}

function settle(h: Hearing, s: NonNullable<Hearing['settled']>) {
  h.status = 'settled'; h.settled = s;
  write(path.join(h.runDir, 'route.md'), `# Route: settled (no hearing)

- **Source:** ${s.source}
- **Pointer:** ${s.pointer}
- **Reason:** ${s.reason}
- **Checked by:** ${s.by === 'ask' ? 'exact `vjs ask` lookup' : 'clerk'}

The court only hears decisions not already settled by the plan, the acceptance criteria
or an existing ruling. No hearing was held and no new judgment was filed.

${ROUTE_CRITERIA}`);
  appendLedger(`| ${today()} | \`${path.relative(h.folder ?? h.root, h.runDir)}/route.md\` | Settled, no hearing: ${cell(h.question, 80)} → ${cell(s.pointer, 120)} | ${h.linear ?? '—'} | settled |`, h);
  appendJournal(`## ${hm()} court settled-check [${h.scope}] — ${h.slug}
- **Context:** jurisdiction ${h.scope}; run \`${h.runDir}\`.
- **Belief:** already settled by ${s.source}.
- **Decision:** no hearing held; pointer ${s.pointer}.
- **Confidence:** 80%.
- **Surprise:** none.
- **Mistake:** none yet.
- **Lesson:** the settled-check runs before routing (Will, 6 Oct 2026).
- **Links:** linear ${h.linear ?? '—'}.`);
  saveHearing(h);
  write(path.join(h.runDir, 'RESULT_READY'), `settled: ${s.pointer}`);
}

export interface OpenOpts { window?: string; tier?: Tier; appealOf?: string; grounds?: string; question: string; slug?: string; scope?: string; plan?: string[]; acceptance?: string[]; askKey?: string[]; evidence?: string[]; linear?: string; route?: string; test?: boolean }
export function hearOpen(keyArg: string | undefined, o: OpenOpts) {
  const tier: Tier = o.tier ?? 'first';
  if (tier !== 'first') return appealOpen(tier, o);
  if (!o.question?.trim()) throw new Error('--question is required');
  if (o.route && !['quick', 'full'].includes(o.route)) throw new Error('--route must be quick or full');
  const scope = o.scope ?? scopeOf();
  if (registry() && !jurisdiction(scope)) throw new Error('Unknown jurisdiction: ' + scope);
  const folder = folderOf(scope);
  const slug = o.slug ? slugify(o.slug) : slugify(o.question);
  const key = keyArg ?? `jellytot:${scope.toLowerCase()}:${slug}`;
  // First instance sits in the jurisdiction: run folders live with the project. Test/smoke: _tests ([2026] D3 2).
  const base = o.test ? path.join(folder, 'court', 'runs', '_tests') : path.join(folder, 'court', 'runs');
  let runDir = path.join(base, `${today()}-${slug}`);
  for (let n = 2; fs.existsSync(runDir); n++) runDir = path.join(base, `${today()}-${slug}-${n}`);
  fs.mkdirSync(path.join(runDir, 'roles'), {recursive: true});
  const files = (xs?: string[]) => (xs ?? []).map(abs);
  const h: Hearing = {version: 1, scope, tier: 'first', folder, key, question: o.question.trim(), slug, linear: o.linear ?? null,
    plan: files(o.plan), acceptance: files(o.acceptance), askKeys: o.askKey ?? [], evidence: o.evidence ?? [],
    requestedRoute: o.route ?? null, runDir, root: root(), createdAt: new Date().toISOString(), status: 'open', tmuxWindow: o.window};
  for (const f of [...h.plan, ...h.acceptance]) if (!fs.existsSync(f)) throw new Error('Settled-check source not found: ' + f);
  const ev = h.evidence.map((e, i) => { const p = abs(e); return `### E${i + 1}: ${e}\n${fs.existsSync(p) && fs.statSync(p).isFile() ? readMaybe(p, 4000) : e}`; }).join('\n\n');
  write(path.join(runDir, 'case.md'), `# Case — ${scope}

- **Date:** ${today()}
- **Question key:** \`${key}\`
- **Question:** ${h.question}
- **Linear:** ${h.linear ?? '—'}
- **Plan:** ${h.plan.join(', ') || '—'}
- **Acceptance criteria:** ${h.acceptance.join(', ') || '—'}
- **Run:** \`${runDir}\`

## Evidence
${ev || '_None supplied._'}`);
  saveHearing(h);
  // Step 0a: exact res judicata on the hearing key and every --ask-key. Deterministic, no model.
  const asked = [key, ...h.askKeys].map(k => ({key: k, standing: lookup(k)}));
  const hit = asked.find(a => a.standing && a.standing.status.startsWith('standing'));
  if (hit) {
    settle(h, {source: 'ruling', pointer: `${hit.standing!.citation} (.justice/${hit.standing!.file}) via vjs ask ${hit.key}`, reason: 'an existing standing ruling answers the question', by: 'ask'});
    return h;
  }
  // Step 0b: the clerk reads the plan, acceptance criteria and the rulings on the record.
  const src = (label: string, xs: string[]) => xs.length ? xs.map(f => `### ${label}: ${f}\n\n${readMaybe(f)}`).join('\n\n') : `_No ${label.toLowerCase()} supplied._`;
  const rulings = readIndex().map(r => `- ${r.citation} — ${r.questionKey} (.justice/${r.file})`).join('\n') || '_No VJS rulings yet._';
  write(path.join(runDir, 'settled-check.md'), `# Settled-check — ${h.question}

Decide ONLY whether one of these sources already answers the question. Do not decide the
question. "Settled" needs a source that actually answers it, not one that is merely related.

## Exact \`vjs ask\` lookups
${asked.map(a => `- \`${a.key}\`: open`).join('\n')}

## Plan
${src('Plan', h.plan)}

## Acceptance criteria
${src('Acceptance criteria', h.acceptance)}

## VJS rulings on the record (single citator, all jurisdictions; this one files as ${loadConfig().citationCourtCode})
${rulings}

## Readable judgments of ${scope} (${path.join(folder, 'judgments', 'INDEX.md')})
${readMaybe(path.join(folder, 'judgments', 'INDEX.md'), 6000) || '_None._'}
${folder !== root() ? `\n## Organisation judgments (bind every jurisdiction; ${R('judgments', 'INDEX.md')})\n${readMaybe(R('judgments', 'INDEX.md'), 6000) || '_None._'}\n` : ''}
## Decision ledger of ${scope} (latest rows)
${readMaybe(path.join(folder, 'ledger', 'INDEX.md'), 100000).split('\n').slice(-40).join('\n') || '_None._'}
`);
  write(path.join(runDir, 'clerk-prompt.md'), clerkPrompt(h));
  return h;
}

export function hearSettle(dir: string, o: {source: string; pointer: string; reason: string}) {
  const h = readHearing(dir);
  if (h.status !== 'open') throw new Error(`Hearing is already ${h.status}`);
  if (tierOf(h) !== 'first') throw new Error('An appeal is never settled by the clerk: run it');
  if (!['plan', 'acceptance', 'ruling'].includes(o.source)) throw new Error('--source must be plan, acceptance or ruling');
  if (!o.pointer?.trim() || !o.reason?.trim()) throw new Error('--pointer and --reason are required');
  if (o.source === 'plan' && !h.plan.some(f => o.pointer.includes(path.basename(f)))) throw new Error('A plan pointer must name one of the supplied plan files');
  if (o.source === 'acceptance' && !h.acceptance.some(f => o.pointer.includes(path.basename(f)))) throw new Error('An acceptance pointer must name one of the supplied acceptance-criteria files');
  if (o.source === 'ruling') {
    const cites = readIndex().map(r => r.citation);
    const okCite = cites.some(c => o.pointer.includes(c));
    const m = o.pointer.match(/judgments\/[^\s)]+\.md/);
    const okFile = !!m && fs.existsSync(R(m[0]));
    if (!okCite && !okFile) throw new Error('A ruling pointer must name a citation on the record or an existing judgments/… file');
  }
  settle(h, {source: o.source, pointer: o.pointer.trim(), reason: o.reason.trim(), by: 'clerk'});
  return h;
}

const CourtConfig = z.object({roleModel: z.string().min(1), roleEffort: z.enum(['low', 'medium', 'high']),
  researcherModel: z.string().min(1), researcherEffort: z.enum(['low', 'medium', 'high'])}).strict();

/** Resolve every hearing worker from the same court block, never the provider default. */
export function courtRoleConfig(cfg: Config, role = 'judge'): Config {
  const court = CourtConfig.parse(cfg.court);
  const researcher = role === 'researcher';
  const model = researcher ? court.researcherModel : court.roleModel;
  const effort = researcher ? court.researcherEffort : court.roleEffort;
  return {...cfg, model, traditionalFallbackModel: undefined,
    dispatch: {...cfg.dispatch, effort}, codex: cfg.codex ? {...cfg.codex, effort} : undefined};
}

export function requireHearingKernel(cfg: Config) {
  if (cfg.jellytot?.leanAndGate === false)
    throw Object.assign(new Error('Hearing requires the kernel gate; leanAndGate is off ([2026] JEL 6)'), {code: 9});
}

const PanelOpinion = z.object({vote: z.enum(['claimant', 'defendant']), ruling: z.string(), reasoning: z.string(), lawApplied: z.array(z.string())})
  .refine(v => opinionWordCount(v) <= OPINION_WORD_LIMIT, v => ({message: opinionRepairMessage(v)}));

export async function hearRun(dir: string, o: {route: string; reason: string; brief?: string}) {
  const cfg = loadConfig();
  requireHearingKernel(cfg);
  const roleCfg = courtRoleConfig(cfg);
  const h = readHearing(dir);
  if (h.status !== 'open') throw new Error(`Hearing is already ${h.status}`);
  if (tierOf(h) !== 'first') return appealRun(h, o, roleCfg);
  if (!['quick', 'full'].includes(o.route)) throw new Error('--route must be quick or full');
  if (!o.reason?.trim()) throw new Error('--reason is required: route.md always records why');
  const briefFile = o.brief ? abs(o.brief) : path.join(h.runDir, 'brief.md');
  if (!fs.existsSync(briefFile)) throw new Error('Clerk brief not found: ' + briefFile);
  const brief = fs.readFileSync(briefFile, 'utf8');
  const route = o.route as 'quick' | 'full';
  h.route = {route, reason: o.reason.trim()}; saveHearing(h);
  write(path.join(h.runDir, 'route.md'), `# Route: ${route}

- **Settled-check:** not settled (clerk checked the plan, acceptance criteria and rulings; see settled-check.md)
- **Route reason:** ${h.route.reason}
${h.requestedRoute ? `- **Requested by filer:** ${h.requestedRoute}\n` : ''}
${ROUTE_CRITERIA}`);
  const {setDispatchOutDir, setDispatchCwd} = await import('./llm/dispatchProvider.js');
  setDispatchOutDir(h.runDir); setDispatchCwd(sessionDir(h));
  const provider = await getProvider(roleCfg);
  const evidence = readMaybe(path.join(h.runDir, 'case.md'), 6000);
  const t0 = Date.now(); const phases: {phase: string; ms: number}[] = [];
  const timed = async <T>(phase: string, f: () => Promise<T>) => { const s = Date.now(); const r = await f(); phases.push({phase, ms: Date.now() - s}); return r; };
  const {adjudicate} = await import('./adjudication/coordinator.js');
  let panel: z.infer<typeof PanelOpinion>[] = [], dissents: z.infer<typeof PanelOpinion>[] = [];
  let subs: Record<string, string> = {};
  const packet: any = {schemaVersion: 1, question: h.question, relief: '', actor: 'jellytot-court-clerk',
    facts: [`CLERK'S BRIEF:\n${brief}`, `EVIDENCE (with sources):\n${evidence}`], matter: h.linear ?? 'adhoc'};
  const deps: any = {config: roleCfg};
  if (route === 'full') {
    const ask = (name: string, vars: Record<string, string>, promptName: string) => {
      const {system, user} = renderPrompt(name, vars);
      return provider.complete({promptName, caseId: h.slug, system, user});
    };
    const [cl, df] = await timed('submissions', () => Promise.all([
      ask('hear-claimant', {question: h.question, brief, evidence}, 'claimant'),
      ask('hear-defendant', {question: h.question, brief, evidence}, 'defendant')]));
    write(path.join(h.runDir, 'submission-claimant.md'), cl); write(path.join(h.runDir, 'submission-defendant.md'), df);
    const [rc, rd] = await timed('rebuttals', () => Promise.all([
      ask('hear-rebuttal', {side: 'CLAIMANT', question: h.question, own: cl, opposing: df, ownEvidence: evidence, opposingEvidence: evidence}, 'claimant-rebuttal'),
      ask('hear-rebuttal', {side: 'DEFENDANT', question: h.question, own: df, opposing: cl, ownEvidence: evidence, opposingEvidence: evidence}, 'defendant-rebuttal')]));
    write(path.join(h.runDir, 'rebuttal-claimant.md'), rc); write(path.join(h.runDir, 'rebuttal-defendant.md'), rd);
    subs = {claimant: cl, defendant: df, claimantRebuttal: rc, defendantRebuttal: rd};
    packet.claimant = {argument: `${cl}\n\n${rc}`, evidenceIds: []};
    packet.defendant = {argument: `${df}\n\n${rd}`, evidenceIds: []};
    const specLaw = readMaybe(justice('SPEC-LAW.md'), 20000);
    const priorRulings = readIndex().slice(-20).map(r => `${r.citation} ${r.questionKey}`).join('\n') || 'none';
    const opinions = await timed('panel', () => Promise.all([1, 2, 3].map(seat => {
      const {system, user} = renderPrompt('judge-hearing', {seat: String(seat), question: h.question, brief, evidence, ...subs, specLaw, priorRulings});
      return completeJson(provider, PanelOpinion, {promptName: `judge-${seat}`, caseId: h.slug, system, user}, cfg.maxJsonRepairs);
    })));
    opinions.forEach((op, i) => write(path.join(h.runDir, `opinion-judge-${i + 1}.json`), JSON.stringify(op, null, 2)));
    const votes = {claimant: opinions.filter(x => x.vote === 'claimant').length, defendant: opinions.filter(x => x.vote === 'defendant').length};
    const win = votes.claimant > votes.defendant ? 'claimant' : 'defendant';
    panel = opinions.filter(x => x.vote === win); dissents = opinions.filter(x => x.vote !== win);
    const lead = panel[0];
    write(path.join(h.runDir, 'deliberation.md'), `# Deliberation\n\n- Votes: claimant ${votes.claimant}, defendant ${votes.defendant} → majority for the ${win}\n\n` +
      opinions.map((x, i) => `## Judge ${i + 1} (${x.vote})${x.vote === win ? '' : ' — dissent'}\n\n**Ruling:** ${x.ruling}\n\n**Reasoning:** ${x.reasoning}\n`).join('\n'));
    deps.traditional = async () => ({ruling: lead.ruling,
      reasoning: lead.reasoning + (dissents.length ? ` (Majority ${panel.length}–${dissents.length}; dissent recorded in the run folder.)` : ' (Unanimous panel of three.)'),
      lawApplied: [...new Set(opinions.flatMap(x => x.lawApplied ?? []))].slice(0, 8)});
  }
  const result: any = await timed('bench-and-file', () => adjudicate(packet, h.key, deps, true));
  if (result.status !== 'resolved') {
    h.status = 'failed'; saveHearing(h);
    write(path.join(h.runDir, 'result.md'), `# Result\n\nNot resolved: ${result.status} — ${result.reason ?? (result.missing ?? []).join(', ')}`);
    throw Object.assign(new Error(`Hearing not resolved: ${result.status} ${result.reason ?? ''}`), {code: result.status === 'pending' ? 8 : result.status === 'needs_evidence' ? 7 : 9});
  }
  const ruling = result.ruling;
  h.citation = ruling.citation; h.judgment = path.join(root(), '.justice', ruling.file);
  if (route === 'quick') write(path.join(h.runDir, 'deliberation.md'), `# Deliberation\n\nQuick route: one judge (VJS first instance).\n\n**Ruling:** ${ruling.ruling}\n\n**Reasoning:** ${ruling.reasoning}\n`);
  // Readable judgment, judgments/INDEX and ledger through court-file (the readable record).
  const courtFile = path.join(os.homedir(), '.local/bin/court-file');
  const cf = spawnSync('/usr/bin/python3', [courtFile, '--scope', h.scope, '--question', h.question, '--decision', ruling.ruling,
    '--title', h.question.slice(0, 80), '--slug', h.slug, '--status', h.runDir.includes('/_tests/') ? 'test' : 'binding', '--filed-by', 'vjs hear (clerk)',
    '--ruled-by', `Court (${route} route, ${ruling.citation})`, '--citation', ruling.citation, '--run', h.runDir,
    ...(h.linear ? ['--linear-ref', h.linear] : []), '--json'], {encoding: 'utf8'});
  let readable: string | null = null;
  for (const line of (cf.stdout ?? '').split('\n')) { if (line.startsWith('{')) { try { readable = JSON.parse(line).path ?? readable; } catch { /* text line */ } } }
  h.readable = readable; h.status = 'heard'; saveHearing(h);
  write(path.join(h.runDir, 'result.md'), `# Result — ${ruling.citation}

- **Route:** ${route} (${h.route.reason})
- **Citation:** ${ruling.citation}
- **VJS judgment:** \`${h.judgment}\`
- **Readable judgment:** \`${readable ?? 'court-file failed: ' + (cf.stderr ?? '').slice(0, 300)}\`
- **Roles:** ${route === 'full' ? 'claimant, defendant, two rebuttals, three judges' : 'one judge'} on ${roleCfg.model} via ${cfg.provider}; clerk is the Codex session

## Ruling

${ruling.ruling}

## Reasoning

${ruling.reasoning}
${dissents.length ? `\n## Dissent\n\n${dissents.map(d => d.ruling + ' — ' + d.reasoning).join('\n\n')}\n` : ''}`);
  appendJournal(`## ${hm()} court hearing [${h.scope}] — ${h.slug}
- **Context:** jurisdiction ${h.scope}; route ${route}; run \`${h.runDir}\`.
- **Belief:** heard by VJS (${roleCfg.model} via ${cfg.provider}); clerk was the Codex session.
- **Decision:** ${ruling.citation}: ${cell(ruling.ruling, 300)}
- **Confidence:** 70%.
- **Surprise:** none.
- **Mistake:** none yet.
- **Lesson:** Will may overrule any ruling.
- **Links:** ${ruling.citation}; judgment ${readable ?? h.judgment}; linear ${h.linear ?? '—'}.`);
  const roleManifests = fs.readdirSync(path.join(h.runDir, 'roles')).filter(f => f.endsWith('.manifest.json')).map(f => {
    const m = JSON.parse(fs.readFileSync(path.join(h.runDir, 'roles', f), 'utf8'));
    return {file: f, verdict: m.verdict, resolved_model: m.resolved_model, dispatch_depth: m.dispatch_depth, cwd: m.cwd, tools: m.tools};
  });
  write(path.join(h.runDir, 'run.json'), JSON.stringify({ok: true, scope: h.scope, key: h.key, question: h.question, route, routeReason: h.route.reason,
    citation: ruling.citation, judgment: h.judgment, readable, runDir: h.runDir, provider: cfg.provider, model: roleCfg.model, roles: roleManifests,
    totalMs: Date.now() - t0, phases, finishedAt: new Date().toISOString()}, null, 2));
  write(path.join(h.runDir, 'RESULT_READY'), `${ruling.citation} ${readable ?? h.judgment}`);
  setDispatchOutDir(null); setDispatchCwd(null);
  return h;
}

async function appealRun(h: Hearing, o: {route: string; reason: string; brief?: string}, cfg: Config): Promise<Hearing> {
  const tier = tierOf(h) as 'appeal' | 'supreme';
  if (o.route !== tier) throw new Error(`--route must be ${tier} for this run folder`);
  if (!o.reason?.trim()) throw new Error('--reason is required: route.md always records why');
  const briefFile = o.brief ? abs(o.brief) : path.join(h.runDir, 'brief.md');
  if (!fs.existsSync(briefFile)) throw new Error('Clerk brief not found: ' + briefFile);
  h.route = {route: tier, reason: o.reason.trim()}; saveHearing(h);
  write(path.join(h.runDir, 'route.md'), `# Route: ${TIER_NAME[tier]}\n\n- **Appeal of:** ${h.appealOf} (jurisdiction ${h.scope})\n- **Bench:** ${tier === 'supreme' ? 'five judges and a synthesis; binds every jurisdiction' : 'three judges and a synthesis'}\n- **Reason:** ${o.reason.trim()}\n`);
  const {setDispatchOutDir, setDispatchCwd} = await import('./llm/dispatchProvider.js');
  setDispatchOutDir(h.runDir); setDispatchCwd(sessionDir(h));
  const t0 = Date.now();
  const {runAppeal} = await import('./appeal.js');
  let out;
  try { out = await runAppeal(h.appealOf!, h.grounds!, {supreme: tier === 'supreme', config: cfg}); }
  catch (e) { h.status = 'failed'; saveHearing(h); write(path.join(h.runDir, 'result.md'), `# Result\n\nNot decided: ${e instanceof Error ? e.message : e}`); setDispatchOutDir(null); setDispatchCwd(null); throw e; }
  h.outcome = {upheld: out.upheld, replacement: out.replacement};
  const filed = out.replacement ? readIndex().find(r => r.citation === out.replacement) : null;
  h.citation = out.replacement ?? h.appealOf; h.judgment = filed ? path.join(root(), '.justice', filed.file) : undefined;
  const decision = out.upheld ? `Appeal dismissed; ${h.appealOf} stands. ${out.ruling ?? ''}`.trim() : (out.ruling ?? '');
  // Readable copies: Jellytot judgments/ (the appellate benches sit there) and the affected jurisdiction's judgments/.
  const courtFile = path.join(os.homedir(), '.local/bin/court-file');
  const cf = spawnSync('/usr/bin/python3', [courtFile, '--scope', registry()?.orgKey ?? 'ORG', ...(h.scope !== (registry()?.orgKey ?? 'ORG') ? ['--also-scope', h.scope] : []),
    '--question', `${TIER_NAME[tier]}: ${h.question}`, '--decision', decision, '--title', `${TIER_NAME[tier]}: appeal of ${h.appealOf}`.slice(0, 80), '--slug', h.slug,
    '--status', h.runDir.includes('/_tests/') ? 'test' : 'binding', '--filed-by', `vjs hear (${TIER_NAME[tier]} clerk)`,
    '--ruled-by', `${TIER_NAME[tier]} (${out.upheld ? 'upheld ' + h.appealOf : h.appealOf + ' overturned by ' + out.replacement})`,
    ...(out.replacement ? ['--citation', out.replacement] : []), '--run', h.runDir, ...(h.linear ? ['--linear-ref', h.linear] : []), '--json'], {encoding: 'utf8'});
  let readable: string | null = null;
  for (const line of (cf.stdout ?? '').split('\n')) { if (line.startsWith('{')) { try { readable = JSON.parse(line).path ?? readable; } catch { /* text */ } } }
  h.readable = readable; h.status = 'heard'; saveHearing(h);
  write(path.join(h.runDir, 'result.md'), `# Result — ${TIER_NAME[tier]}: appeal of ${h.appealOf}

- **Outcome:** ${out.upheld ? `upheld — ${h.appealOf} stands` : `overturned — superseded by ${out.replacement}`}
- **VJS judgment:** \`${h.judgment ?? '(no new ruling; the original stands)'}\`
- **Readable judgment:** \`${readable ?? 'court-file failed: ' + (cf.stderr ?? '').slice(0, 300)}\`
- **Bench:** ${tier === 'supreme' ? 'five' : 'three'} judges and a synthesis (${cfg.model} via ${cfg.provider}); clerk is the Codex session at the court root

## Ruling

${out.ruling ?? ''}

## Reasoning

${out.reasoning ?? ''}
`);
  // court-file wrote the ledger rows (master and the jurisdiction's view).
  appendJournal(`## ${hm()} ${TIER_NAME[tier]} — appeal of ${h.appealOf} [${h.scope}]
- **Context:** run \`${h.runDir}\`; grounds: ${cell(h.grounds ?? '', 200)}
- **Decision:** ${out.upheld ? 'upheld' : 'overturned → ' + out.replacement}: ${cell(out.ruling ?? '', 300)}
- **Links:** ${h.appealOf}${out.replacement ? ', ' + out.replacement : ''}; judgment ${readable ?? h.judgment ?? '—'}; linear ${h.linear ?? '—'}.`);
  const roleManifests = fs.readdirSync(path.join(h.runDir, 'roles')).filter(f => f.endsWith('.manifest.json')).map(f => {
    const m = JSON.parse(fs.readFileSync(path.join(h.runDir, 'roles', f), 'utf8'));
    return {file: f, verdict: m.verdict, resolved_model: m.resolved_model, dispatch_depth: m.dispatch_depth, cwd: m.cwd, tools: m.tools};
  });
  write(path.join(h.runDir, 'run.json'), JSON.stringify({ok: true, tier, scope: h.scope, appealOf: h.appealOf, outcome: h.outcome, judgment: h.judgment, readable,
    runDir: h.runDir, provider: cfg.provider, model: cfg.model, roles: roleManifests, totalMs: Date.now() - t0, finishedAt: new Date().toISOString()}, null, 2));
  write(path.join(h.runDir, 'RESULT_READY'), `${out.upheld ? 'upheld ' + h.appealOf : out.replacement} ${readable ?? ''}`);
  setDispatchOutDir(null); setDispatchCwd(null);
  return h;
}
