# Canonical publication — what remains to commission

A plan only. It has no operative effect: it grants no permission, lifts no containment and
satisfies no governance check. Sources are `PUBLICATION.md`, `publication/migration-inventory.json`
and `publication/host-commissioning.json` (checkpoint of 2026-09-23); where those are older than
the repository, re-read them before acting.

## Where it stands

- Only the isolated checker worker is enabled. The court, issuer and publisher services are off,
  no credentials are provisioned, and the publisher's protected settings and sudo rule are absent.
- Ten requirements are inventoried: four implemented and tested, one contained, two in
  commissioning, one verified in code but with an uncommissioned court, two under review
  (the privacy boundary; assent and media rules).
- GitHub ruleset `23802409` blocks creation, update, deletion and non-fast-forward changes on
  `main`, `canon` and `vjs-canonical`, with no bypass actors.

## Order of work

Each step names who can do it and what "done" means. Steps 1 to 5 can proceed in parallel; 6 to 8
cannot start until they are done.

1. **Decide `canon`.** Its eight commits file `[2026] VJS 11` to `15` for different law than the
   runtime line's own VJS 11 to 15, so it cannot fast-forward. Owner decision. Done when its
   disposition is recorded through the protected path. Until then publish `main` and
   `vjs-canonical` only.
2. **Select the release.** Build the runtime tip as a reviewed archive and install it read-only
   with `scripts/publication/check-release-archive.py` and `install-reviewed-release.sh`, then
   `verify-host.sh`. Administrator. Done when the host checks pass and the archive and verifier
   digests are recorded in `host-commissioning.json`.
3. **Provision the court jurisdiction.** The protected jurisdiction needs
   `.justice/publication-authority.json` and the private adoption record
   `.court/publication-adoption.json`, and a policy that pins the authority digest.
   Administrator, from evidence only the owner holds. Done when the court service fails closed on
   a drifted grant and files a typed decision on an exact update.
4. **Close the privacy boundary.** An identity-preserving projection and a clean audit of the
   existing findings, with no waiver and no history rewrite. Review-required in the inventory.
   Done when the audit is clean and the projection tests in `test/` pass against the real book.
5. **Close governance.** The substantive governance evaluation (historical assent, jurisdiction,
   media) currently rejects the candidate by design. Done when it clears a candidate, not when it
   is bypassed.
6. **Issue keys.** Distinct court, checks and issuer keys; the policy pins the public keys; run
   `dist/publication/cli.js fingerprint`. Administrator. Done when no key is readable by candidate
   jobs and the fingerprint is recorded.
7. **Create the publisher identity.** A dedicated GitHub App as the only bypass actor on the
   ruleset for the three refs, with no-deletion and no-force-push kept without bypass. Then write
   the protected publisher settings and run `scripts/publication/install-publisher.sh <release>`.
   Owner or organisation administrator only, because it changes the ruleset and holds a private key.
8. **Prove admission live.** On a disposable branch under the same ruleset: one admitted update,
   and refusals for a missing permit, a reused permit, a stale base, a wrong tree, a
   non-fast-forward and a deletion. Done when each is recorded as evidence.

## First publication

Only after step 8: a permit bound to the exact old and new commit for each update.
`vjs-canonical` is a seven-commit fast-forward of the runtime line and `main` a 199-commit one.
Each is a separate permit; one permit never covers two refs.

## What this repository can do and what it cannot

It can carry the code, tests, evidence templates and this plan. It cannot hold credentials, change
the ruleset, act as the host administrator, or supply the owner's adoption evidence, and a change
gate `ALLOW`, a green CI run or a request to merge is not a substitute for any of them.
