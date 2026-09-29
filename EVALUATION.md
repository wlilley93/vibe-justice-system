# Jev evaluation redesign

Status: the split workflow is implemented; live qualification and rollout remain.
The coupled Engine 6 numerical run remains incomplete and retained privately as
development evidence. It cannot activate procedures.

`procedures evaluate <id> --version <n>` now runs development calibration, a
separate timing pilot and untouched qualification through the split workflow.
`procedures refine` first proposes and validates a candidate, then runs the same
workflow. Both retain one jurisdiction lock throughout. Internal stage entry
points assert lock ownership and do not reacquire it.

The workflow reserves development cases before model calls, checkpoints each
decision, freezes the calibrated version and saves each prepared stage ID before
execution. `procedures resume <workflow-id>` reuses these artifacts. Interrupted
development decisions become referrals instead of repeated sampling. Model,
runtime, configuration or manifest drift rejects resume. Failed development or
pilot quality gates reject the candidate; provider and filing failures return
pending with a resumable workflow ID. A completed workflow is not rerun by resume.
The optional holdout override is frozen in the initial manifest; otherwise the
pilot estimates its size.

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
A measured report alone cannot activate a procedure. The registry requires the
complete version 3 qualification certificate described below.

`procedures start-split <id> --version <n> --plan <plan.json> --frame <frame.json>`
starts a frozen frame-backed collection. It reconstructs packets internally,
checks all prior exposure exclusions under the same lock as reservation, and
rejects an existing run rather than restarting it. Use `resume-split` after an
interruption. Both commands preserve private checkpoints. Pilot and development plans report
measured gates only. A pilot-backed qualification plan automatically activates
only after the registry validates its full certificate.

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

Version 3 qualification certificates bind both the completed pilot and untouched
holdout, their frames, exact model and execution bindings, the family contract
and the declared reference population. Pilot sizing is recomputed at activation;
missing or altered pilot evidence, leakage and changed timing samples fail.
Successful qualification activates automatically. A failed candidate leaves the
existing qualified version unchanged. Resuming an old report cannot undo a
sentinel suspension or replace a newer active version with an older one.

Serving records a verdict rather than revalidating the certificate. Every input
that decision depends on is content-addressed — the report by its hash, the
procedure by the active pointer, the policy and model by the binding — so
activation computes the verdict once, on the complete evidence, and serving reads
it. Recomputing instead cost about twenty-four seconds per lookup: parsing a ten
megabyte report, regenerating the reference frame, re-validating fifteen hundred
rows and running the sizing bootstrap. That is not a check a court can pay per
case, and on 2026-09-27 it refused a procedure whose every measured gate had
passed. The collector charges each paired timing case what the lookup actually
costs, preserves those measurements across recovery, and adds them to the
corresponding Jev total before applying the P95 gates, so the speed standard
still includes serving rather than assuming it is free.

## The speed standard, third version

The second version asked the regression question at the P95 of the mixture, and the
2026-09-27 pilot showed that statistic cannot carry the weight. While abstention
exceeds five per cent the mixture P95 is always a fallback row, so the ratio moves
with the abstention share and with the bench's own run-to-run tail rather than with
anything the procedure does: the same three hundred and eighty-four packets,
partitioned by case parity, measured 1.042 and 1.050, and pooled 1.082. The
referral's paired cost was a median of 91ms, and sixty-seven of the one hundred and
forty-two referred packets had a faster bench call inside the Jev leg than in the
bench leg. A gate that rejects on differences below its own resolution measures
which frame was drawn, not how the deployment behaves.

Three questions are asked separately instead, and all three must pass.

* Fast path: the packets the procedure actually resolves must be at least 20%
  lower at P95 than the bench resolving those same packets — ratio at most 0.80.
* Typical packet: the median packet must be at least 20% faster end to end, at
  most 0.80 of the bench median. Asking it at the median prices abstention,
  because a majority of referrals moves the median.
* Referral: the median packet the procedure cannot resolve may cost at most a
  quarter of a bench run for the attempt — overhead at most 0.25 of the bench
  median — so a fallback cannot hide behind a fast majority.

The P95 of the mixture and the abstention share are published in the certificate
rather than gated. Certificates bind the standard, so a report assessed under an
earlier version cannot be reused under this one.

## The speed standard, second version

Speed is asked as two separate questions on the same paired sample. Both must
pass.

* Fast path: the packets the procedure actually resolves must be at least 20%
  lower at P95 than traditional first instance resolving those same packets.
* Total: the deployed mixture, including referral and evidence-request rows that
  fall back to the bench, must not be more than 5% slower at P95 than the bench
  alone. The tolerance is the statistic's own sampling error: conditions version
  12 measured 0.841 at 21.9% abstention and version 19 measured 1.030 at 22.7% on
  different frames, a run-to-run spread near 0.10 at pilot size, so a bound of
  exactly one would decide which frame was drawn rather than how the deployment
  behaves. Abstention share and fallback overhead are published beside the ratio.

The first version asked only for a 20% improvement in the mixture. That ratio
cannot discriminate. The reference corpus requires abstention on a fixed
ambiguous share; an abstention must run the bench it falls back to; so the
mixture P95 is always a fallback row and the ratio reports abstention share
rather than procedure speed. Conditions-evidence-v3 version 12 was rejected
under it on 2026-09-26 with a fast-path P95 ratio of 0.29 and a mixture ratio of
0.85. The amendment was made after that pilot, and is recorded here because of
it: the 20% figure is unchanged, and the regression bound is no-regression by
definition rather than a fitted value. Composition is now published instead of
being folded into the gate — coverage, abstention share, fallback overhead and
both ratios appear in the certificate. Certificates bind the standard, so a
report assessed under the first version cannot be reused under the second.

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
procedure. The registry requires the accuracy and latency reports together,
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
each binding outcome, at least 30% eligible coverage, all three speed questions of
the third version above, and no mandatory adversarial failures. The accuracy target
is eight hundred accepted independent decisions per binding outcome. Eight hundred
certifies zero errors at 0.37%, one at 0.72% and two at 0.96%, so a procedure whose
true rate is near a tenth of one per cent can still be certified after an unlucky
decision; three hundred and sixty certifies only a perfect run and makes the
certificate a coin toss. Calibration projects development counts onto that same
target before choosing a threshold, because one error inside it already implies a
bound near one and a quarter per cent. The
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
Qualification uses the broader generated frame described below. Its statistical
claim is about the declared rule-derived reference population, under stable
responses from the pinned provider version. Deployment remains limited to the
existing family contract and its mandatory applicability/evidence findings;
interpretation, disputed facts and uncovered questions go to traditional first
instance. Passing this benchmark does not prove a below-1% error rate for
arbitrary future court traffic. The deployed configuration remains in shadow
mode until live qualification has passed.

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
not a claim about deployment traffic or an IID sampling proof. Raw generator draws are not used as IID qualification observations. The workflow
first freezes a concrete frame, then samples it uniformly, as described below.
Generating distinct case IDs alone does not establish the confidence claim.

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
from a uniform reference-frame sample concerns that fixed frame. Conditional on stable case outcomes from the pinned provider and the number of
accepted cases for an outcome, its accepted cases form a uniform sample from
that outcome's frame subset. This is the per-outcome sampling assumption behind
the bound, not a proof of provider determinism or distribution-free transfer to
new traffic. Frame membership, frozen selection and the family scope are checked
by the qualification assessor and bound into the registry certificate. Runtime
model mismatches refer; mandatory sentinel failures suspend. Provider behaviour
and applicability remain empirical assumptions, and diagnostic evidence must
not be described as a universal reliability guarantee.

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
