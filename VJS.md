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
An explicit key with a recorded structured packet cannot be reused with different inputs;
use a distinct question or appeal. Old explicit-key precedents retain their lookup behavior.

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

## Qualification and refinement

`procedures init` saves inactive seeds. Current seeds use the IDs
`completion-evidence-v2`, `scope-evidence-v2` and `conditions-evidence-v2`.
Earlier candidates remain readable; the new seeds do not overwrite their versions.
Applicability and identity questions are separate from the merits. Declared disputed
facts deterministically refer to traditional first instance before any Jev call;
Jev cannot decide that a submitted dispute should be ignored. Agent refinements
still cannot change their source procedure's mandatory questions.

`procedures evaluate <id>` develops thresholds,
freezes a manifest, then evaluates an untouched holdout and mandatory adversarial cases.
The small legacy seed corpus is diagnostic only: eight completion scenarios,
eight scope scenarios and two condition scenarios. Renaming actors or objects does
not create independent cases. Evaluation now samples a declared rule-derived
population of express quantitative completion claims, grants and conditions. Its
oracle evaluates limits and observed values directly, including equality boundaries,
missing observations and material disputes. Semantic identity excludes rendering
names, split labels and evidence ordering. Duplicate and cross-split groups are
rejected before model calls; the frozen manifest records the population, seed and
complete corpus digest. These statistics describe that synthetic population, not
arbitrary deployment language or all possible cases in a family. The mandatory
adversarial suite remains additional, fixed and non-waivable.
`procedures refine <id> --case packet.json` asks the traditional bench for a revised graph,
validates it, and runs the same qualification workflow. It may revise optional questions,
selectors and routes but cannot alter fixed mandatory questions, scope, outcomes or evaluator.
New families are outside this release's activation mechanism.

Activation requires all of:

- Per binding outcome, a one-sided 95% Clopper–Pearson error upper bound below 1%.
- At least 30% eligible family coverage, excluding exact hits and mechanical resolutions.
- At least 20% lower P95 total resolution time than the traditional bench.
- Every mandatory adversarial case passing with its prescribed disposition.

With zero errors, 299 independent accepted examples per outcome cross the statistical
bound. Small pilots cannot qualify. Variants of a base case remain in one split. Synthetic
rule-derived cases supply reference labels; generated fixtures are deliberately narrow and
do not establish performance across arbitrary real-world distributions. Historical/model
comparisons do not override the reference evaluator. Qualification binds the complete
procedure, contract, prompts, execution policy and exact model version. Candidate versions
also bind the reference evaluator version; reports from before the sampling repair
cannot activate a procedure. Candidate versions
remain immutable and inactive during evaluation; the existing qualified version continues.

Qualification report version 2 also pins the traditional comparison provider,
explicitly requested model and model identities reported by the provider. A
readiness probe establishes that identity before development; every subsequent
completion and JSON repair must match its pinned policy. Missing identity or drift leaves the
run pending. Earlier reports lacking this evidence cannot activate a procedure,
and changing the configured baseline model invalidates active selection.

Benchmarks alternate order and use isolated copies of the jurisdiction. They include packet
preparation, intake, graph rounds, traditional referrals and actual verified filing. An evidence
request is timed conservatively through a no-new-evidence referral; external waiting is not
counted. Live evaluation is not an ordinary unit test. Failed gates leave the candidate inactive.
New evaluations keep a versioned frozen manifest and per-case checkpoints. After an
execution failure, `procedures resume <evaluation-id>` continues the same ordered cases;
it does not rerun development or choose new thresholds. Code, Node version, prompts,
configuration and jurisdiction must match the frozen runtime fingerprint. Completed
rows and model findings are reused. Failed attempts remain recorded and their elapsed
time is charged; an interrupted step also conservatively includes its downtime. If a
Jev decision was interrupted before its result became durable, that case refers to
the traditional bench without another Jev sample. Failed sentinels remain failures.
Provider completions, Jev requests and responses, checkpoint diagnostics and verified
benchmark records stay privately under the evaluation directory. Historical manifests
without checkpoints cannot be resumed. Engine binding version 4 invalidates earlier
qualification bindings; no acceptance threshold has been relaxed.
Fresh runs exclude substantive case identities already exposed by earlier development,
completed evaluations, failures or checkpoints. The exclusion set is frozen in the
manifest so recovery reconstructs precisely the same remaining cases.
`procedures sentinels <id> --version N` reruns the mandatory suite and suspends the matching
active binding on failure. Earlier rulings remain standing unless successfully appealed.

## Records and failures

Decision traces store inputs, full provider distributions, model and procedure versions,
active/inactive answers, path transitions and timings. `procedures replay <trace> --id <id>
--version N` re-executes a trace only with matching recorded inputs; it makes no model calls.
Judgment reasons are templates over active findings and applicable rules, not invented
accounts of hidden model reasoning. Full records stay in ignored `.court/` storage.

An evidence request returns `needs_evidence`, `verified: false`, exit 7. One resubmission is
allowed using `resubmissionOf`; unresolved resubmission refers automatically. A provider or
kernel failure returns `pending`, `verified: false`, exit 8. A negative merits ruling is a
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

Engine binding version 6 also hashes the traditional first-instance prompt and
fallback execution settings (provider/model selection, explicit refusal fallback, JSON/proof repair limits,
Lean timeout and prover configuration). Total-resolution qualification includes that
fallback, so changing its measured behavior invalidates active qualification just as
changing Jev questions does. Removing the prompt also invalidates the binding.
Engine 4 and 5 reports remain preserved evidence but cannot activate an Engine 6 procedure;
the corrected version requires a fresh untouched qualification run.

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

This repository now opts into both pinned Opus 4.8 refusal fallback and shared-state
referral context for fresh evaluation. Neither setting constitutes qualification;
the three seeded families remain inactive until every gate passes.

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
