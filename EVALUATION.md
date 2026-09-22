# Jev evaluation redesign

Status: implementation work remains. The coupled Engine 6 numerical run was
stopped incomplete; its rows, provider outputs and filing checkpoints are retained
privately. It is not deployment qualification. The current `procedures evaluate`
command still uses that older coupled design and must not be presented as the
redesigned workflow below.

The split plan, accuracy and latency schemas validate frozen case identities,
exposure exclusions, mandatory sentinels and a latency subset selected before
results. The collector owns the jurisdiction lock and derives accuracy rows for
timed cases from the same benchmark checkpoints. Other cases call Jev alone.
Resume checks runtime, configuration, packets and saved rows; interrupted
decisions refer without resampling. `procedures resume-split <evaluation-id>`
resumes an existing manifest and honours the jurisdiction wait setting.

Plans with `frameSelection` require the exact version 2 reference frame, verified
by regenerating its worlds from the declared seed and exposure exclusions. Validation
reconstructs its uniform selection and oracle labels, checks exclusions and case
order, and chooses the finite-population error bound. The run manifest snapshots
the frame so recovery does not depend on a mutable external file. Older unbound
split plans remain measurable development artifacts, not frame-backed evidence.
Neither report format is accepted by the current activation registry.

`procedures start-split <id> --version <n> --plan <plan.json> --frame <frame.json>`
starts a frozen frame-backed collection. It reconstructs packets internally,
checks all prior exposure exclusions under the same lock as reservation, and
rejects an existing run rather than restarting it. Use `resume-split` after an
interruption. Both commands preserve private checkpoints and report measured
gates only; neither activates a procedure.

`procedures prepare-split <id> --version <n>` creates an initial 64-case
paired timing pilot, including the mandatory sentinels in its accuracy evidence.
It freezes evaluator-generated frames, random selection seeds, procedure and
runtime bindings and prior exposure exclusions. It probes the traditional
provider's identity but makes no Jev calls. Use its returned plan/frame paths
with `start-split`.

After completion, `prepare-split <id> --version <n> --pilot <evaluation-id>`
validates that pilot and prepares a fresh qualification sample. It rejects
binding errors, sentinel failures, incomplete or changed evidence, inadequate
coverage and version drift before any new provider call. All pilot bases are
excluded. The default accuracy count targets 360 accepted cases per outcome
using pilot outcome frequencies; this is a planning cushion, not a replacement
for the measured error bound. An explicit `--holdout` override is frozen before
execution and cannot alter a running plan.

Timing sizing uses paired empirical resampling of the pilot's full-path rows.
For candidate sizes 64, 128, 256 and 512 it calculates 500 resampled pairs of P95
estimates, choosing the first whose central 90% empirical widths are at most
20% of the pilot P95 for both paths. If none meets the target, preparation stops.
This is a bounded planning heuristic, not a confidence interval or evidence of
unseen tails. It implements the resampling principle illustrated in
[CMU's bootstrap lecture](https://www.stat.cmu.edu/~cshalizi/uADA/13/lectures/lecture-slides-06.pdf).
The method, pilot evidence digest and sizing trials are bound into the frozen
plan; no holdout results influence sizing.

Deployment scope, provider/sampling assumptions and automatic activation
integration remain outstanding.

## Separate the evidence

1. Deterministic integration tests exercise branching, malformed responses,
   dependency inputs, inactive answers, referral, evidence requests, filing,
   recovery and appeals. Scripted providers make these repeatable.
2. Live development diagnostics challenge the semantic predicates and supply
   failure evidence to procedure refinement. They may tune questions, routing and
   thresholds; none of their semantic bases can become untouched holdout data.
3. Accuracy qualification calls the pinned Jev model on independent rule-derived
   holdout packets. Reference labels come from validated scenario worlds, never a
   traditional model's agreement. Retain all decisions, requests and referrals.
4. A separately frozen latency sample compares both complete execution paths on
   equivalent packets: preparation, model rounds, automatic referrals and verified
   filing. Jev-only timings cannot satisfy this gate.

All four are necessary. Passing development diagnostics does not activate a
procedure. The registry must require the accuracy and latency reports together,
with matching procedure, contract, prompts, execution policy, model and authority
bindings, plus the mandatory adversarial suite.

## Sampling and stopping

Freeze development exclusions, acceptance thresholds, holdout identities, latency
sample identities and sample sizes before holdout execution. Select latency cases
without seeing their outcomes or timings; include requests and referrals instead
of selecting only fast-path successes. Estimate the required latency sample size
from separate pilot data about tail variability, then freeze it. Do not reduce
samples or retry decisions after observing favourable results. Provider or filing
failures remain pending and recover through checkpoints.

Retain the existing gates: one-sided 95% error upper bound below 1% separately for
each binding outcome, at least 30% eligible coverage, at least 20% lower P95 total
resolution time, and no mandatory adversarial failures. Approximately 299 accepted
independent error-free cases per outcome suffice for the accuracy bound; the
number processed depends on coverage and outcome balance. Latency does not need
to be measured on every accuracy case. No timing defaults should be fabricated to
make accuracy-only rows satisfy the old report schema.

## Population and applicability

Cover completion stages and event sequences, the identity and scope of grants,
exceptions and revocation, and established conditions with affirmative, negative
and unknown evidence. Vary substantive worlds and evidence relationships, not
just names or phrasing. Keep every rendering of a base world in one split.
Exclude exact precedents and predicates the production mechanical path already
resolves from fast-path coverage. A code oracle over a test's hidden world does
not itself prove that the submitted natural-language evidence is mechanically
decidable; the production input and mechanical evaluator determine that.

The finite scenario corpus is a challenge set, not representative sampling.
Broader population generation and an explicit account of deployment applicability
remain prerequisites for authoritative rollout. Shadow mode remains in force.

## Candidate broader population

`semanticPopulation.ts` now generates completion stages and stage-specific
quantities (including evidence about the wrong stage), grant action/environment/
recipient sets, exclusions and revocation, and nested AND/OR/NOT conditions with
explicit unknown facts. Labels come from the scenario oracle. Missing authority
fields that are absent from submitted evidence are normalized before case
identity is assigned. Renaming, injection and evidence-order variants retain the
same semantic base. Previously exposed bases are excluded and bounded generation
fails rather than inventing independence if a stratum is exhausted.

The declared candidate profile draws reference outcomes at 40% positive, 40%
negative, 10% missing evidence and 10% referral, then selects previously unseen
worlds in the requested stratum. This is a finite, rejection-sampled profile,
not a claim about deployment traffic or an IID sampling proof. Its sampling
properties, outcome weighting and deployment applicability must be resolved
before connecting it to statistical activation. Generating distinct case IDs
is necessary for the current independence checks but is not sufficient evidence
for the confidence claim. No qualification or live model run uses this population
by default yet.

## Uniform reference frames and finite-population bounds

`referenceFrame.ts` freezes a concrete case set before model access. It derives
labels from validated worlds and selects development/holdout subsets uniformly
using separate saved seeds. Exposed bases can be excluded before construction
or selection. The frame hash binds its worlds, rendering seed and creation time;
selection never depends on model answers or timings.

For a fixed finite population, uniform sampling without replacement admits
Chernoff concentration bounds through Hoeffding's convex-order reduction;
see [Bardenet and Maillard, Lemma 1.1](https://arxiv.org/html/1309.4029).
Our finite-population utility inverts `n * KL(errors/n || p) = -log(alpha)`
for a conservative upper bound. With no errors this becomes
`1 - alpha^(1/n)`, retaining the 299-case threshold at 95% confidence.
Exact small-population hypergeometric calculations test its coverage.

This does not validate the generator's weighted rejection stream as IID. Inference
from a uniform reference-frame sample concerns that fixed frame. Before activation,
the remaining workflow must establish per-outcome sampling assumptions and
provider stability, and state the deployment scope the frame supports. Frame
membership and frozen selection are now verified by the measured-gate assessor. These primitives do not assert that arbitrary court traffic has
the frame's distribution; the current activation registry does not consume them.

## Refining from development diagnostics

`procedures refine-diagnostic <id> --version <n> --diagnostic <uuid>` validates a
completed diagnostic against the exact source procedure, model and execution
binding. It regenerates every diagnostic packet and oracle label rather than
accepting report-supplied labels as authority. The bench receives all observed
outcomes, including correct decisions that should be preserved, through the
existing immutable-contract refinement path. A saved provenance record binds
the source report and candidate. No disagreements produce no proposal. An
accepted proposal remains inactive and must pass fresh pilot and qualification
runs; diagnostic success alone cannot activate it.
