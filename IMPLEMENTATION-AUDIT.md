# Adaptive Jev adjudication: implementation and rollout audit

Reviewed at `2a7c7b8`. This is an evidence map, not a completion certificate or
publication permission. Runtime code has not changed since the reviewed release
`fe8a7da`; subsequent changes are records and documentation. The protected public
candidate is `a2d18f4`, not this worktree's HEAD. Its technical verification passed
649 tests in 52 files, TypeScript, Lean build, proof replay, boundary and enforcement
checks (record/0129.md). The initial regression timeout remains recorded.

Subsequent changes: VJS 16–17 establish loader-membership and legal-role standards
for historical governance review. Record/0136.md changes the intake prompt to
distinguish defining verification standards from applying existing conditions.
That runtime change requires fresh qualification and is not part of the protected
candidate or release identified above. Per-record governance application remains
outstanding.

## Implementation evidence

The following behaviors have implementation and regression evidence. This does not
establish live qualification, arbitrary real-world accuracy or remote deployment.

| Original requirement | Implementation | Regression evidence |
| --- | --- | --- |
| Legacy and structured `rule` share intake; `ask` stays exact and `search` separate | `src/cli.ts`, `src/adjudication/coordinator.ts` | `test/cli-adjudication.test.ts`, `test/adjudication.test.ts` |
| Exact standing hits call neither model; configurations without Jev retain traditional adjudication | Coordinator lookup precedes provider creation; absent Jev goes directly to the bench | Same two suites |
| Four validated types; explicitly absent actors, parties and evidence | `src/adjudication/types.ts` | `test/adjudication.test.ts` |
| Stable substantive identity excludes model, time and execution strategy | `substantive`, `identify`, authority context in types/coordinator | Identity and explicit-key cases in `test/adjudication.test.ts` |
| Structured explicit keys cannot be reused for different substantive inputs | Private reservations checked before lookup/model calls | Explicit-key and pending/evidence-request cases in the same suite |
| Mechanical checks, common intake and three bounded families | `mandatoryReferral`, `missingEvidence`, `INTAKE`, `CONTRACTS`, `seed` in procedures; coordinator | Adjudication and scenario-corpus suites |
| Uncovered interpretation/modelling questions reach traditional first instance | Intake `other` and unqualified-family referral | Adjudication suite |
| Graph and execution schedule are separate; inactive answers do not vote | `src/adjudication/engine.ts`; mandatory findings checked at binding terminals | Broad/lazy, inactive-answer, routing and contract tests in adjudication suite |
| Follow-ups wait for selected findings and retain contrary evidence | Dependencies render prior answers as fallible findings; every state retains the full packet | Follow-up/counterevidence test in adjudication suite |
| Focus selectors and changed premises | Evidence-kind selectors focus question instructions; dependency answers supply the selected premise. There is no destructive evidence filtering | Follow-up test; trace-context and referral-context suites |
| Reject malformed references, cycles and generated executable code | Data-only schemas and `validateProcedure` | Graph/refinement rejection cases in adjudication suite |
| Six rounds, ten seconds, four requests maximum in flight; payload-sized batches | Default policy and executor; intake consumes one round and the same deadline | Execution-budget and batching cases in adjudication suite |
| Reuse only matching inputs, assumptions and versions | `src/adjudication/replay.ts` checks rendered inputs and procedure/model binding | Replay and changed-input tests in adjudication suite |
| Separate Choice/Noul/Score adapter; full distributions, private global credential, pinned Jev version | `src/adjudication/jev.ts`, answer schemas | Adapter validation and model mismatch cases in adjudication suite |
| Traditional fallback once, in-process, under the existing lock | Coordinator and CLI mutating wrapper; `benchReferralContext` | Referral/failure cases, `test/lock.test.ts`, referral-context suite |
| Autonomous propose → validate → evaluate → activate/reject | `procedures refine`, refinement and qualification workflow modules | Refinement, diagnostic-refinement and qualification-workflow suites |
| Proposals cannot alter family authority, mandatory predicates, oracle labels or qualification | Fixed contracts, mandatory-question preservation, validated graph, registry activation gates | Refinement/contract tests and split-qualification suite |
| Existing qualified version continues while a candidate is evaluated | Immutable candidate files; active pointer changes only on passing qualification | Registry cases in adjudication and split-qualification suites |
| Per-binding-outcome one-sided 95% upper error bound below 1%; coverage ≥30% | Split evidence assessment and finite sampling | Split-evaluation, finite-sampling and frame-bound-evaluation suites |
| Fast-path P95 at least 20% below traditional, mixture no more than 5% slower at P95; no mandatory adversarial failures | Split assessment, certificate validation and sentinel checks | Split-qualification, qualification-workflow and adjudication suites |
| Freeze thresholds before untouched holdout; group variants by base; insufficient samples fail | Development, reference-frame selection, split preparation and workflow | Qualification-corpus, reference-frame, split-preparation and workflow suites |
| Deterministic reference labels; historical/model comparisons are diagnostic | Semantic population and scenario oracle; qualification scope binds reference frame | Semantic-population, scenario-corpus and frame-bound-evaluation suites |
| Qualification binds implementation, prompts, policy and models; aliases cannot silently replace Jev | Engine binding, executable digest and registry revalidation | Executable-digest, baseline-identity, Codex-provider and registry tests |
| First-instance rank, templated active-findings reasons, private full traces | `renderFastRuling`, coordinator, court store | Adjudication, records and trace-context suites |
| Original evidence and linked traces/intake reach automated appeals | Appeal command, precedent challenge and context readers | `test/appeal.test.ts` |
| Only successful Lean enactment can yield a new verified ruling | `src/kernel/enact.ts`, kernel allocator and court filing | Filing-transaction, records and publication suites |
| Prepare payload before allocation; rollback and recover book/judgment/citator atomically | Court store and `src/court/transaction.ts`; CLI recovers under lock | Filing-transaction and appeal suites |
| One evidence resubmission; unchanged retry reuses request; no new draw on unchanged resubmission | Coordinator request records and saved trace/intake validation | Evidence-request/resubmission cases in adjudication suite |
| Provider/kernel failure is pending; negative merits remains successful execution | Coordinator result union and CLI envelope | CLI-adjudication, adjudication and appeal suites |
| `needs_evidence`/`pending` JSON statuses and exits 7/8 | `src/cli.ts`, result schemas | CLI-adjudication suite |
| Sentinel failure suspends affected procedure, not past rulings | `checkSentinels` and registry `suspend` | Sentinel/suspension cases in adjudication and split-qualification suites |
| Benchmarks include preparation, all rounds, referral and verified filing | Evaluation journal and benchmark; serving certificate costs added | Benchmark-recovery, evaluation-recovery and split-runner suites |
| Baseline checks retained; CI builds TypeScript and Lean and replays proofs | Original four baseline test files remain; `.github/workflows/canon-enforce.yml` | Current 649-test result; protected TypeScript/Lean/proof checks |
| V3 documentation and autonomous defaults | `AGENTS.md`, `VJS.md`, `EVALUATION.md`, current configuration | Source inspection and current registry/config read |

## Rollout evidence and remaining work

| Deliverable | Current evidence | Status |
| --- | --- | --- |
| Packet types, executor, adapter and replay harness | Implementation and test evidence above | Implemented |
| Universal intake and three families in shadow before authority | Seeds and coordinator; historical development/pilot records retained | Implemented; no qualified family active |
| Qualification and automatic activation of passing versions | Seven completed GLM-backed pilots failed the required total P95 improvement; no passing certificate exists | Live qualification not achieved |
| Known-family court-generated refinement | CLI workflow and validated inactive candidates; 44 current candidate files | Implemented; refinements still require fresh qualification |
| Requested model route | Current configuration is Codex `zai/glm-5.3-flash`, low effort; provider fallback disabled; Jev `jev-1.13.0` | Configured and exercised by live diagnostics |
| Evidence that a speed change warrants another pilot | Referral JSON formatting diagnostic improved two exposed cases and worsened two; prior higher-effort and schema experiments did not establish a solution | Not achieved; no new holdout justified |
| Publication safety recovery requested after the migration incident | Protected preservation and six technical checks pass; substantive governance still rejects; GitHub ruleset 23802409 remains active with no bypass actors | Incomplete; canonical publication disabled |
| Protected publisher commissioned with real positive and negative remote admission | Court/issuer/publisher provisioning and GitHub App authentication remain outstanding | Not achieved |

The three live `activeProcedure` reads returned null. Test fixtures that activate
synthetic passing certificates prove registry behavior, not live model performance.
Likewise, a Lean change-gate ALLOW is not a publication permit. No overall completion
claim follows from this audit. Finishing requires a qualified measured procedure
where the rollout calls for activation, substantive governance resolution, protected
publisher commissioning and the required remote admission evidence.

A subsequent referral-guide diagnostic (record/0150.md) retained the complete
packet and context while foregrounding the referral reason and active findings.
Four exposed scope cases received three paired observations each through the pinned
GLM route. Median changes ranged from a 21% reduction to a 57% increase; one guided
opinion needed repair. This provides no consistent end-to-end performance result,
and the guide was not adopted. It neither qualifies a procedure nor justifies
repeating the unchanged large live benchmark. Raw diagnostic evidence is private.
