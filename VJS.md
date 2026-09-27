# VJS V3: adaptive adjudication

The court is TypeScript; authority and lawful enactment remain the pinned VPS Lean
kernel. Jev is a bounded first-instance decision procedure, with automatic traditional
first-instance referral. There is no human approval step in adjudication or qualification.

## Interface

`rule <key> --question … --facts …` remains supported. `rule [key] --case packet.json`
accepts the validated schema in `src/adjudication/types.ts`. A packet carries question,
relief, nullable actor and party positions, evidence with stable IDs and sources, disputed
facts and authority references. Parties supply data, never binding procedure instructions.
Missing values remain missing. `ask` is exact lookup; `search` is discovery only.

Generated keys hash canonical substantive inputs, jurisdiction and applicable authority.
Matter labels, resubmission IDs, model versions and scheduling do not change identity.
A structured explicit key is durably bound before model calls, including submissions that
remain pending or request evidence. An unchanged retry can use that key; changed substantive
inputs require a distinct or derived key, or the appeal path for an existing ruling. Key
reservations stay in ignored private runtime storage. Old unbound explicit-key precedents
retain their lookup behavior.

## Execution

1. Return exact standing precedent without model calls.
2. Validate packet references and authority; mechanically check required input presence.
3. Classify through common Jev intake; select a qualified family or run its seed in shadow.
4. Execute the question graph and validate mandatory active findings.
5. Request evidence, refer to the traditional bench, or prepare a first-instance ruling.
6. Verify with Lean and commit book, judgment and citator through a recovery journal.

The seeded contracts cover completion evidence (preparation, dispatch, delivery, completion),
express authority scope, and already established conditions. New interpretation and modelling
questions enter intake but refer whenever no qualified procedure covers them. Presence and
reference checks are mechanical; semantic predicates remain model findings, not code proofs.

Independent ready questions batch up to the configured payload limit. Up to four requests
run concurrently. Speculative answers outside the active path do not vote. A follow-up waits
for its dependencies, receives prior answers labelled as fallible findings, and retains the
full record including contrary evidence. Six rounds and ten seconds of Jev time are default
limits. Exhaustion, uncertain routing, malformed responses, inconsistent findings and model
drift refer once, in-process, while the same jurisdiction lock remains held. Graphs contain
only validated data; references and cycles are checked and no generated code is executed.

New trace entries retain the exact rendered typed question, including its focused
evidence IDs and fallible prior findings, alongside state, answer and input hashes.
Replay verifies those bindings; historical hash-only entries remain readable.
Validated intake answers retain their full distributions, question, inputs, model and
timing in private hash-bound records. Fallback receives them as fallible routing
findings, and rulings link them for automated appeals even when no procedure graph
ran. Missing or changed linked intake records leave an appeal pending.
Evidence requests and pending results report their decision method and a trace
reference when one exists. These metadata fields imply no verified ruling.
In auto mode, a confidently identified known family can request mechanically absent
inputs before its procedure qualifies. Model-derived evidence requests still require a
qualified procedure. Shadow mode retains traditional referral. An unchanged retry returns
the same request; one evidence resubmission is allowed before automatic referral.
A resubmission with no substantive changes goes directly to the traditional bench
with the saved trace, without another Jev sample. Missing or changed saved traces
leave it pending; genuinely new evidence can take the normal decision path.

New opinions obey SPEC-LAW's 150-word limit across the ruling and reasoning
together. Submitted evidence, the question and citation metadata remain complete.
Overlong model output gets bounded repairs; it is never silently truncated.
Filing checks the limit before citation allocation, and unrepaired output leaves
the case pending. The same bound covers appeal opinions and final syntheses.
Historical rulings are preserved unchanged.

## Qualification and refinement

`procedures init` saves inactive seeds: `completion-evidence-v2`,
`scope-evidence-v2` and `conditions-evidence-v3`. Historical seeds keep their
original identities and remain replayable. The conditions seed preserves explicit
AND, OR and NOT structure and distinguishes unresolved evidence from falsehood.
Declared disputed facts deterministically refer before any Jev call. Agent
refinements cannot replace their source procedure's mandatory questions. Proposals may omit
those question fields; the court restores their exact text from the original procedure.
Supplemental questions must be supplied, and explicit changes to mandatory text are rejected.

`procedures evaluate <id> --version N` runs the complete workflow:

1. Reserve independent development cases and select an acceptance threshold.
2. Freeze the calibrated procedure and collect a separate 64-case timing pilot.
3. Reject pilots that fail coverage, mandatory sentinels, either speed screen — 20% lower fast-path P95, and no total P95 regression — or an observed per-outcome error rate above the 1% the holdout enforces. A pilot screens; the holdout qualifies. Demanding no error at all at pilot size is stricter than the standard being screened for. Use passing pilots to freeze an untouched accuracy sample and a smaller timing subset.
4. Collect accuracy with Jev alone except for the selected full-path benchmarks.
5. Validate the complete qualification certificate and activate a passing version.

The jurisdiction lock remains held throughout. `procedures resume <workflow-id>`
continues saved development and evaluation checkpoints without replacing samples.
An interrupted development decision becomes a referral, never another draw.
Provider or filing failures return pending; quality failures reject the candidate.
The default holdout size is estimated from the pilot; an optional `--holdout`
override is frozen before execution. Failed candidates preserve existing authority.

The three families use deterministic scenario worlds with code-derived labels.
Completion cases distinguish stages and quantities; scope cases vary actor,
action, environment, recipient, revocation and exclusions; conditions include
nested Boolean rules and unknown observations. A fixed reference frame is frozen
before model access, and holdout selection is uniform without replacement.
Renaming, evidence order and injection variants do not manufacture independent
cases. All exposed development and pilot bases are excluded from qualification.

Activation requires all of:

- A one-sided 95% error upper bound below 1%, separately for each binding outcome.
- At least 30% eligible family coverage, excluding exact and mechanical resolutions.
- At least 20% lower P95 resolution time on the packets the procedure resolves, measured against traditional first instance resolving those same packets.
- No total P95 regression beyond the ratio's own sampling error: the deployed mixture, including referrals and evidence requests that fall back, must not be more than 5% slower at P95 than traditional first instance alone.
- Every mandatory adversarial case passing with its prescribed disposition.

Frame-backed qualification uses a conservative finite-population bound. With zero
errors, 299 independent accepted cases per outcome cross the bound. The claim
concerns the declared reference frame under stable pinned-provider responses; it
does not guarantee the same error rate for arbitrary future court traffic.
Deployment still requires the family contract's applicability and evidence
findings. Historical rulings and model comparisons are diagnostics, not oracle
labels. See [EVALUATION.md](EVALUATION.md) for the sampling assumptions and scope.

Version 3 certificates bind the pilot and holdout, reference frames, procedure,
contract, prompts, execution policy, exact Jev release and traditional baseline
identity. The registry recomputes pilot sizing, checks chronology and exclusions,
and rejects incomplete or altered evidence. Legacy coupled reports cannot activate.
Resuming a suspended certificate cannot undo its suspension or downgrade a newer
active version. A changed model, policy or measured fallback prompt requires
fresh qualification.

Benchmarks use isolated jurisdictions and alternate execution order. They include
packet preparation, intake, graph rounds, referrals and Lean-verified filing.
Evidence requests are timed through a no-new-evidence referral; external waiting
is excluded. Serving certificate-verification costs are measured for each timed
case and added to its Jev total. Completed measurements and failed-step time are
retained across recovery. An interrupted Jev decision refers without resampling.
Live qualification is separate from ordinary unit tests.

`procedures refine <id> --version N --case packet.json` asks the traditional bench
for a revised graph, validates the immutable contract and runs this same workflow.
`procedures diagnose <id> --version N` runs the smaller development challenge set.
`procedures refine-diagnostic <id> --version N --diagnostic <uuid>` verifies those
packets and oracle labels before proposing an inactive candidate. Neither
command treats diagnostic success as qualification. New families remain candidates.

For explicit stage control, `procedures prepare-split`, `start-split` and
`resume-split` expose the same frozen artifacts and recoverable collector.
`procedures sentinels <id> --version N` suspends the matching active binding when
a mandatory case fails. Earlier rulings remain standing unless successfully appealed.
All raw evidence, checkpoints and provider completions stay in ignored `.court/` storage.

## Records and failures

Decision traces store inputs, full provider distributions, model and procedure versions,
active/inactive answers, path transitions and timings. `procedures replay <trace> --id <id>
--version N` re-executes a trace only with matching recorded inputs; it makes no model calls.
Judgment reasons are templates over active findings and applicable rules, not invented
accounts of hidden model reasoning. Full records stay in ignored `.court/` storage.

An evidence request returns `needs_evidence`, `verified: false`, exit 7. One resubmission is
allowed using `resubmissionOf`; unresolved resubmission refers automatically. When supplying
new evidence for an explicitly keyed submission, omit the key to derive a new one, or provide
a distinct key, while retaining `resubmissionOf`. A provider or kernel failure returns
`pending`, `verified: false`, exit 8. This also applies to appeals; a failed overturn leaves
the original ruling on record. A negative merits ruling is a
successful execution. JSON retains the existing envelope. No provisional ruling is reported
as verified. A prepared filing journal rolls back on the next locked mutation; reads reject
incomplete filings. Payloads are prepared before citation allocation and writes are flushed
before commit. Appeals receive the original evidence, reasons and trace; missing private
source records leave an appeal pending. Supersession preserves the original record.

## Configuration and rollout

Omit `jev` to retain existing traditional provider selection. Configure `jev.model` with an
exact version and `jev.mode` as `shadow` or `auto`. Auto still requires qualification; seeds
are never authoritative merely because configuration says auto. The TypeSafe credential is
read from `TYPESAFE_API_KEY` or `~/.config/typesafe/jev-ai.env` and is never stored in packets.
Keep private runtime records durable and backed up separately from source control.

The repository ships the workflow and inactive seeds. Local small pilots are diagnostics,
not qualification. Deployments must collect adequate accepted independent cases before any
procedure can become authoritative. Refinement and activation require no confirmation.

Engine binding version 7 hashes the traditional first-instance prompt and
fallback execution settings (provider/model selection, explicit refusal fallback, JSON/proof repair limits,
Lean timeout and prover configuration). Total-resolution qualification includes that
fallback, so changing its measured behavior invalidates active qualification just as
changing Jev questions does. Removing the prompt also invalidates the binding.
Earlier coupled reports remain preserved evidence but cannot activate through the
current split qualification registry. Version 7 also permits uncertain supporting
questions with one common destination to continue; mandatory findings and
discriminating routing still enforce their confidence thresholds.

The CLI can perform a provider-native refusal fallback. By default the benchmark
requires the original model identity exactly. Optional `traditionalFallbackModel`
(e.g. `claude-opus-4-8`) explicitly pins one distinct fallback version. With this
policy the CLI uses its event stream: a fallback answer requires a reported refusal
transition from the requested model to that exact fallback, matching usage identities
and final assistant model. Unexplained substitutions, extra models, additional hops
and aliases fail closed. The normal provider safeguards remain enabled; VJS does not
implement its own refusal retries. API providers do not support this policy here.

The policy is frozen before development and included in qualification bindings.
Per-response final models and refusal transitions are retained in private opinion
records, including repair calls; total call time includes the provider fallback.
A changed policy requires fresh development and an untouched holdout. A stopped
single-model run cannot adopt fallback retroactively or discard its failed attempts.

An optional `jev.policy.referralTraceEncoding: "shared-state-v1"` represents repeated
trace state once in a hash-indexed table when supplying referrals to the traditional
bench. Every entry retains a reference to its complete original state, including
counterevidence, inactive answers, distributions and model findings. The private
trace and appeal record remain in their original format. A deterministic decoder
checks references and reconstructs the complete trace for audit. This is lossless
representation, not evidence summarization.

Omitting the setting retains the original prompt representation and qualification
binding. Opting in changes the execution-policy binding, so existing qualification
cannot authorize the new representation. It is not enabled by default and has no
live performance or accuracy qualification yet. Benchmarks use the same chosen
representation as production referrals; their baseline leg has no Jev trace.

The optional `shared-authority-v2` value additionally replaces exact repeated
governing text and court-supplied authority facts with explicit references. Its
decoder restores the complete context, including the original shared-state trace,
and verifies the context digest. Contrary evidence and source roles are preserved.
Small contexts that would grow retain their original representation. This policy
requires fresh qualification; payload reduction alone proves no latency benefit.

This repository uses the Codex server with `deepseek/deepseek-flash` and shared-authority
referral context for fresh evaluation. The older Claude refusal-fallback option described
above is not the active baseline. No provider or encoding selection constitutes
qualification; the three seeded families remain inactive until every gate passes.

The current rollout uses `jev.mode: "shadow"` while the quantitative qualification
population is checked against broader deployment applicability. A registered passing
version alone does not enable authoritative fast-path rulings in this rollout.

`scenarioCorpus.ts` provides broader deterministic **development diagnostics** for
completion stages, scope restrictions and revocation, and logical conditions.
`scenarioDiagnostics()` pairs each semantic case with an adversarial rendering;
these are finite challenge cases, not extra independent qualification samples.
This diagnostic library is not wired into automatic qualification or deployment.
Broader representative sampling and live evaluation remain required.

Run `vjs procedures diagnose <id> --version <n>` to inspect the broader family
scenario corpus with the configured pinned Jev model. This development command
holds the jurisdiction lock, saves full question/response and graph evidence under
private `.court/evaluations/diagnostics/`, and reports errors by semantic base rather
than counting paired renderings as independent cases. It reserves scheduled base
identities before the first request, including interrupted runs, to prevent later
holdout reuse. It does not invoke the traditional bench, file judgments, measure
comparative resolution latency, qualify or activate procedures. Use its findings to
inform refinements; qualification still requires a fresh representative holdout.
