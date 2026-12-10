# VJS V3 agent contract

VJS is an autonomous TypeScript court over the pinned VPS Lean kernel. Follow
standing authority. For a new question use `rule`; for disagreement use `appeal`.
The V2 `route`, permit, `validate`, and `local-ci` commands are archived, not runtime APIs.

```sh
npm run build
node dist/cli.js ask '<exact-key>'
node dist/cli.js rule '<key>' --question 'Question' --facts 'Facts'
node dist/cli.js rule --case packet.json
node dist/cli.js appeal '<citation>' --grounds 'Grounds'
npm test
(cd lean && lake build && lake env leanchecker Vjs)
node dist/cli.js gate --staged
```

Exact lookup and search are separate. All new first-instance submissions share intake.
A qualified Jev procedure can propose a first-instance ruling; otherwise the traditional
bench runs automatically in-process. No human adjudication, approval or fallback is part
of this flow. Model findings are not proofs. New rulings become authoritative only after
successful Lean verification and transactional filing. `needs_evidence` (exit 7) and
`pending` (exit 8) imply no ruling or permission. Supply the returned request ID as
`resubmissionOf` when responding to the one allowed evidence request.

Keep the jurisdiction lock throughout mutation. Do not recursively invoke the CLI from
fallback. Keep model calls and network calls outside the Lean kernel. Do not introduce
provisional-success enactments or weaken qualification to activate a candidate.

The gate judges only by the book of record. It exits 1 with no verdict when the generated
Lean is not what `.justice/book.json` renders, or when the working ledger differs from the
staged one: stage the ledger and `lean/Vjs/` together, or restore them from git. A change
whose ledger does not extend its base is denied under Charter Art. 5 (exit 6). The ledger,
`lean/Vjs/Book.lean` and `lean/Vjs/Examples.lean` are written by enactment, never by hand.
`law enact` refuses operative, entrenched or superseding law on the first call and prints a digest;
repeat it with `--confirm <digest>` to enact. That is a confirmation, not an authorization.

Known-family refinements use `procedures refine`; candidate changes cannot remove
mandatory requirements or change reference labels. Qualification and activation are
automatic. Live qualification is separate from unit tests and requires an exact Jev
model version, untouched holdout, all mandatory sentinels and full filing benchmarks.

Public records contain system decisions only. Raw packets, traces, evaluation reports,
credentials and referral records stay private under ignored `.court/` paths. Credentials
come from the environment or the global TypeSafe key file, never packets or logs. Preserve
private records for appeals and backups; do not publish them. Record material implementation
decisions in a 50–150 word `record/NNNN.md`. Run TypeScript, tests and Lean checks before
completion; `scripts/preci.sh` runs the current local checks.

The authority hierarchy remains the enacted VPS book and VJS court hierarchy:
first instance, appeals court, supreme court. Jev adds no rank. Earlier V2 documents are
historical; see `VJS.md` for the implemented V3 protocol.

## Publication containment

A change-gate `ALLOW`, successful proof replay, user request to merge, or green candidate
CI does not constitute a publication permit. Canonical GitHub refs are frozen. Follow
`PUBLICATION.md` and the migration inventory; do not remove containment or grant bypass
merely to publish a repair. A protected automated publisher and end-to-end remote tests
must be commissioned before canonical publication resumes. Local merging does not publish.
