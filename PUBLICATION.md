# Canonical publication recovery

Canonical publication is **disabled**, not certified safe. GitHub ruleset `23802409`
blocks creation, updates, deletion and non-fast-forward changes on `main`, `canon`, and
`vjs-canonical`, with no bypass actors. GitHub's default branch is `main`; local `canon`
is not a synonym for the remote default. A disposable branch under the same ruleset
rejected an authenticated owner update, and its ref remained unchanged. The probe was
removed. No canonical ref was moved by the test.

Repository administrators can edit GitHub policy. A local hook can be bypassed. Neither
is an absolute defense against the administrator controlling the trust boundary.
The threat model here is unauthorized changes by ordinary contributors, coding agents,
candidate code and candidate workflows, with the publisher administrator trusted.

## What was lost

The 2026-08-23 V3 migration (`821aee2`) replaced the V2 operational machinery with a
narrower change gate and a pre-commit installer. The 2026-09-01 CI update (`9d46f22`)
removed permit, operational governance and privacy checks. Proof replay remained,
but publication authorization was absent from the proved gate's input vocabulary.
Historical GitHub protection settings have not been established.

`publication/migration-inventory.json` records each recovered requirement and its
current status. Pending requirements are not deemed equivalent or grandfathered in.
The existing private denylist audit found 16 matches across 11 files in the current tracked tree;
these concern two registered identifiers. One is embedded in standing lookup keys and
linked record metadata; the other appears in archived citation comments. Credential
material was not identified by that audit. The hashed register remains private. Do not publish it,
waive findings, or rewrite public history as part of an installation shortcut.

The scanner now rejects Git read failures (including unreadable files returning exit 1),
redacts sensitive diagnostic locations, and correctly scans added lines resembling diff
headers. Python isolated mode prevents candidate modules or `PYTHONPATH` from supplying
scanner imports. Its existing tracked-text scope remains: it is not an arbitrary binary/media
scanner. Clean text scans pass; unresolved findings still block clearance. Standing keys
must not be silently renamed as a privacy repair: an identity-preserving record migration
and public/private projection need to be designed and verified first.

## Private projection implementation

`src/publication/projectionIdentity.ts` implements the private exact-key identity
component required by VJS 11. It creates random opaque labels and validates a total,
injective map against both the source-key inventory and every public label before
resolving a lookup. Repeated historical keys share one identity; case and Unicode
distinctions are preserved. The map contains original private keys and belongs only
in protected storage. Missing preimages, collisions and incomplete domains fail closed.

`src/publication/projectionArchive.ts` preserves supplied original bytes with a
separate source inventory and whole-archive digest. Under the jurisdiction lock it
publishes complete, synced archives into private storage without overwriting existing
archives. Reads verify byte digests, inventory completeness and private read-only
permissions. Actor and custodian metadata identify claims, not authority.

`src/publication/projectionSource.ts` acquires the complete regular-file inventory
from an exact Git commit, checking blob identities and ignoring replacement objects
and checkout/export transformations. Unsupported links and submodules fail closed.
The protected caller remains responsible for selecting the trusted source commit.

`src/publication/projectionCourt.ts` checks decoded rulings in citator order,
requiring the same standing citation for every original key, identical holdings,
rank and execution evidence, and an unchanged complete authority book and genesis.
Without a presentation plan it permits only exact-key labels and physical judgment
locators to differ. A registered reversible plan additionally permits case labels
and non-entrenched book titles/summaries; all other carried fields remain identical.

`src/publication/projectionDocuments.ts` uses the live court parsers to build
isolated key-only document candidates and reject citator, frontmatter and payload
inconsistencies. A replay against the preserved source snapshot carried all six
indexed judgments and twelve book entries through the invariant checks. This is
not privacy clearance: filenames and other record text are still unchanged.

`src/publication/projectionRuntime.ts` resolves original keys using the committed
`.justice/projection.json` pins and protected `.court/projection/` identity artifact
and original archive. All public labels need preimages before any lookup. Missing
or changed custody fails closed. Original and opaque keys share filing identities;
structured adjudication also checks reservations stored under either spelling.
Authority hashing restores mapped presentation metadata through the verified private
artifact, preserving the identity of unchanged structured submissions. Operative
rules, holdings, status and dates remain current, so real authority changes still
change case identity.
The live jurisdiction has no projection marker: this remains tested integration,
not an installed migration. Provisioning must preserve historical reservations.

`src/publication/projectionPresentation.ts` binds reversible opaque substitutions
to the private identifier register. The document builder updates visible text,
locators and encoded payloads together and validates carried court authority.
A private candidate from the preserved source had zero registered-identifier text
matches across 684 text files; 36 binary files remain untouched. This narrow text
result is not complete boundary or governance clearance, and no candidate is live.

These are migration components, not a migrated court:
complete projected document validation, Lean replay and protected service integration
remain unfinished.

## Candidate verification and archived media

An isolated candidate from `ed357f9` passed the actual tracked-text scanner,
TypeScript, 532 tests, its own Lean build and independent proof replay. Five
historical raw runtime files were retained privately and excluded from its Git index.
The live jurisdiction and canonical refs remain unchanged.

Extracted text and metadata from all 31 archived PDFs (569 pages) exposed registered
identifiers in six PDFs, including historical citations and operative text. There
were no extraction failures or empty text pages. The eleven embedded images and five PNGs now have digest-bound local OCR,
metadata and visual/alpha review with no registered identifier findings. The six
PDF text findings still require private custody; the clean tracked-text scan alone
does not grant privacy clearance. The proposed treatment is byte-exact private custody with
supplementary public notices, not rewritten historical law. The initial VJS request remained pending after GLM word-limit repair exhaustion.
After quantitative repair feedback, the unchanged packet produced verified
[2026] VJS 13: private retention is permitted subject to a digest-bound public
inventory, restricted-access navigation, explicitly non-authoritative notices,
image/PNG review and independent checks. The Codex migration agent is the named
custodian. No publication permit or waiver issues; the freeze remains.

`src/publication/mediaCustody.ts` generates and validates digest-bound supplementary
notices and a candidate Gazette navigation overlay. It rejects absent preimages,
altered notices, public original paths and original bytes under other filenames.
The isolated candidate now retains all six affected PDFs privately, exposes six
clearly non-authoritative notices and discloses restricted access before PDF or
derived-page navigation. Missing or altered custody data cannot restore PDF fallback.
Original Gazette legal metadata remains unchanged. The exact original image bytes passed scoped identifier review (record 0084).
Verification of the complete final candidate and protected custody commissioning
remain outstanding; this is not a live migration.

## New protocol

`lean/Vjs/Publication.lean` defines the executable admission function and proves that
missing permits and invalid signatures deny admission and that an admitted permit binds
to the exact requested update. The TypeScript bridge obtains the verdict from Lean;
there is no alternate TypeScript allow implementation.

An Ed25519-signed permit binds:

- repository identity and complete destination ref;
- expected old commit, proposed commit and proposed tree;
- policy-content digest and installed-verifier digest;
- issuance/expiry times and a random, one-use permit ID;
- a separately signed court receipt for an already verified ruling;
- a separately signed receipt covering TypeScript, tests, Lean, proof replay,
  governance, privacy boundary and enforcement checks.

Court, checks and permit issuer use distinct keys and roles. Candidate-supplied JSON,
raw model approval and a GitHub check with a matching display name are insufficient.
The trusted receipt producers must observe verification themselves. The receipt schema
is an attestation interface; it does not magically make an untrusted signer trustworthy.

`src/publication/receipts.ts` coordinates receipt production inside the protected
services. The checks service requires all seven independent verifier implementations,
binds every observation to the exact update and signs only after all succeed. The court
service requires a typed standing permission, record and proof digests, and exact update
binding, supplied during a verified filing session. It ignores an adapter's returned
approval object. An interrupted session yields no receipt. Both roles validate their
signing key against the protected policy and recheck installation integrity before
signing. Observation digests bind the evidence; the adapters must retain that evidence.

These are service orchestration interfaces, not independent proof verifiers themselves.
There are no default passing implementations, caller-selected programs or exposed signing
CLI. Production adapters must replay the actual court proof under its jurisdiction lock
and independently evaluate all required checks in isolation from signing credentials.
The isolated check adapters and live service wiring remain unfinished. Scripted test
adapters establish orchestration behavior only and confer no publication authority.

`courtAdapter.ts` now verifies an existing typed publication ruling in the protected
jurisdiction. It acquires the court lock, recovers interrupted filing, checks exact
update binding, judgment/citator agreement, a single standing ruling and absence of
book supersession, then requires generated book source to match the ledger. It runs
the Lean build and independent proof replay before supplying evidence to the receipt
signer within the lock. Ledger identifiers and comments are validated before replay;
candidate configuration and candidate code must never be installed in this jurisdiction.
The adapter ignores prose approvals and `execution.verified`. Lean proves the book's
legitimacy; it does not independently establish the merits of the typed permission.
The publication-case workflow now uses the existing adjudication coordinator and
traditional first-instance provider to create typed decisions. The service constructs
the exact update question and retains the original submission privately. Uncertainty,
invalid output, unsupported authority or provider failure leaves the case pending.
New decisions are filed transactionally and independently replayed under the same
court lock before returning verified. A failed replay rolls back the filing. Both
permissions and denials are authoritative court results; only permissions can yield
court receipts. Exact retries do not invoke the model, and changed substantive inputs
require a distinct question or appeal. Existing ordinary prose rulings cannot serve
as publication permission. Live service/model provisioning and isolated checks remain
deployment requirements. Tests use a scripted bench with real filing and Lean replay;
they do not demonstrate the quality of live publication judgments.

Court locks now fail closed on missing, malformed or apparently abandoned owner data.
Automatic stale-lock removal had a race with a newly acquired lock. Recovery requires
a supervisor to quiesce all court workers before removing an interrupted lock and
recovering the filing journal. This operational recovery does not adjudicate the case.

The protected policy pins public keys, roles, refs, repository and maximum lifetime.
Its digest is recomputed on issuance and admission. The installation digest covers the
executing publication modules, Node version, Lean source, compiled publication proof,
Lake configuration, dependency manifest and toolchain pin. The supervisor still must
protect the installation, runtime dependencies, clock, state and private keys. Hashing
mutable code is not a substitute for that operating-system boundary.

## Receive enforcement

`src/publication/receive.ts` is a server-side pre-receive entry point. It reads the old
and new object IDs from Git, resolves the tree from received objects, confirms the current
ref and fast-forward relation, and invokes the trusted installed Lean checker. It never
loads candidate configuration, executes candidate code or obtains authority from a file
inside the incoming tree. Git quarantine variables remain available to Git but are
removed before Lake runs.

Canonical creation/deletion and multi-ref publication are denied by this protocol.
They require a separate controlled initialization/migration procedure. An accepted permit
is durably consumed before Git updates the ref. If the receive subsequently fails, the
permit is burned; an automated issuer must supply a fresh one. Revoked or used IDs deny
admission. Concurrent/abandoned authorization locks fail closed; a trusted supervisor may
recover a lock only after confirming that no receiver is active. Git enforces the final
compare-and-swap against the old ref, protecting the interval after verification.

The hook accepts a base64url JSON envelope via `git push -o vjs-permit=...`. Client-side
`--no-verify` cannot bypass a server-side hook. The end-to-end tests use real Git push,
a disposable bare remote, signed fixture receipts and the actual Lean decision function.
They cover both valid admission and rejection, not only command exit codes on a mock.

## Tools and deployment

Build with `npm run build` and `(cd lean && lake build && lake env leanchecker Vjs)`.
The privileged tools are separate from ordinary court calls:

```sh
node dist/publication/cli.js fingerprint /protected/policy.json
node dist/publication/cli.js issue /protected/policy.json update.json court.json checks.json \
  --key-id issuer --private-key /protected/issuer.pem
node dist/publication/cli.js verify /protected/policy.json update.json permit.json
node dist/publication/cli.js revoke /protected/policy.json PERMIT_ID
node dist/publication/cli.js adjudicate /protected/court-service.json update.json packet.json
```

The court service file contains exactly `jurisdiction` and `policy`, both absolute
protected paths. The bench settings come from that jurisdiction's `vjs.config.json`;
environment overrides and mock provider configuration are rejected. The command
returns the standard JSON envelope (pending uses exit 8, either filed decision uses
exit 0), always with `publicationAuthorized: false`. It neither signs receipts nor
publishes. A separately configured protected court signer verifies permission using
the adapter before issuing a receipt. No live service file or signing key is installed.

`verify` is diagnostic and never authorizes a push: its request comes from a caller.
Only the receiver derives Git facts and consumes authorization. Install a pre-receive
hook that invokes an absolute, protected Node executable and the installed
`dist/publication/receive.js /protected/policy.json`. Enable Git's push-options support
on that server. Keep the state directory outside the candidate repository and back it up.

GitHub.com does not expose custom repository pre-receive hooks. Therefore these tests do
**not** establish that GitHub is running the new verifier. GitHub remains frozen. To
commission autonomous GitHub publication, an isolated publisher must own the only bypass
identity (a dedicated GitHub App), verify the same protocol, and perform an atomic guarded
ref update. Candidate jobs must have no access to its credentials or trusted receipts.
Do not enable a generic Actions, administrator or all-deploy-keys bypass. Retain independent
no-deletion/no-force-push rules without bypass. The GitHub publisher integration and its
live successful-admission test remain deployment work, not completed functionality.

`src/publication/publish.ts` now provides publisher-side admission: it derives the
remote base and candidate tree through a trusted transport, verifies scope, policy,
installation and Lean admission, and durably consumes the permit before invoking
the write transport. `gitTransport.ts` uses an explicit exact-base Git lease after
the independent fast-forward check. A concurrent remote update fails without being
overwritten. Write credential acquisition happens only after admission and consumption;
an unavailable broker or failed push burns the permit. Tests exercise actual Git
transport, including successful publication to a disposable remote, racing updates,
replay, invalid receipts and unavailable credentials. The GitHub URL adapter exists,
but no App credential broker or running publisher service is installed. These tests
are not evidence of live GitHub admission. Transport objects, mirror configuration
and credential brokers must all belong to the protected installation, never caller
or candidate input. The new modules change the verifier digest and require a newly
reviewed installation before deployment.

`githubApp.ts` supplies the credential-broker implementation for that protected
transport. It is a library awaiting service wiring and deployment, not a live
publisher. Protected settings pin the App client ID, installation, numeric repository
ID and repository name. The callback loads an RSA key only when the admitted write
requests credentials, signs a short-lived App JWT, and requests an installation token
for that one repository with `contents: write`. Workflow modification requires an
explicit protected `workflows` setting. Returned permissions and expiry are checked;
an independent repository-list request must confirm exactly the pinned repository.
Redirects are disabled. The token is supplied through a repository-specific Git HTTP
header in the trusted subprocess environment, never an argument, URL or saved Git
configuration. Errors omit API bodies, tokens and key material. The key loader and
broker settings must belong to the protected publisher, never candidate input.

This code follows GitHub's [installation-token API](https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app)
and [App JWT requirements](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app).
Mocked API tests establish request and validation behavior; they do not demonstrate
live App credentials, remote admission, service isolation or canonical publication.
No bypass is granted by adding the broker. Installation tokens are not cached or saved;
their provider-issued lifetime is at most one hour, with one minute of clock tolerance.

The company-agent SSH entry point is an unprivileged `cell`, but a separate administrative
connection is available. On 2026-09-22 it provisioned four isolated no-login identities
(`vjs-court`, `vjs-checker`, `vjs-issuer`, `vjs-publisher`), private role directories, and
the checksum-pinned Lean 4.33.1 compiler. Reviewed release
`c31612a0054ec1e8650fa055cb088dfc57593417` is installed root-owned and read-only. Its
TypeScript build, all 78 tests and Lean proof replay passed on the host. Post-installation
checks confirmed that all four roles cannot write the installation, access Docker or enter
another role’s directory; the installed bridge returned Lean’s missing-permit denial.
Git has one exact safe-directory entry for the immutable root-owned VPS dependency because
Lake consults its remote URL. Candidate directories are never registered this way.

The administrator-only scripts in `scripts/publication/` reproduce preparation, installation
of a reviewed archive, and host checks. They must never be exposed to candidate jobs. The
archive checksum establishes transport integrity, not independent approval of its contents.
No service, signing key, model credential, GitHub App or bypass has been provisioned.
Live receipt services, sandboxed candidate evaluation and the GitHub publisher deployment
remain incomplete. Host isolation checks are a commissioning checkpoint, not a publication receipt.
See `publication/host-commissioning.json` for the installed version and measured evidence.
No human adjudication/approval step is introduced; operational credentials and host isolation
are deployment prerequisites, not court decisions.

The latest read-only release is `5240dab3f7ab0d6806bb51b2f82b093d9e7e630b`,
installed on 2026-09-23. Its host checks passed TypeScript, all 378 tests across
35 files, Lean build/proof replay, role isolation and missing-permit denial.
The archive and installed verifier digests are recorded in
`publication/host-commissioning.json`. This installation did not repoint the
existing checker worker, which remains on `61e85c4`, or activate the court,
issuer or publisher. The publisher settings, launcher and sudo rule remain
absent. Earlier release results above are historical commissioning checkpoints.

## Adopted competence and remaining deployment

Verified ruling **[2026] VJS 11** sets identity-preservation conditions and declined
publication under the original deferral. In response to the scoped adoption proposal,
the sovereign instructed “Proceed as best”. **[2026] VJS 12** records that adoption,
derives from genesis and resolves only the specified repository/ref scope. The original
deferral remains readable; federation is still deferred. No individual publication
permission or waiver follows from adoption.

The protected policy must pin the digest of `.justice/publication-authority.json`.
Both adjudication (including exact hits) and independent receipt verification require
the grant, its unchanged standing statute, genesis binding and private adoption evidence.
Missing or drifting authority fails closed before the bench or signing callback. The
receipt binds the verified grant digest, and the signer checks it against its own policy.
The private evidence is `.court/publication-adoption.json`; it records the instruction
and the exact proposal, not a claimed cryptographic user signature. Its initial custody
and association with the sovereign remain explicit provisioning trust assumptions.
A candidate-supplied grant or config cannot replace the protected service policy.

Reviewed release `61e85c4`, including the authority verifier and public grant, is
installed read-only on the host. The court service remains uncommissioned: its private
adoption record and authority-pinned policy must be provisioned before enabling it. Governance and privacy clearance,
signing services and remote enforcement commissioning remain outstanding. Containment
remains active throughout.

The traditional CLI completion provider now runs in safe mode with tools, MCP and
session persistence disabled, with separate system instructions. Unsupported CLI
versions and provider failures fail closed; there is no unrestricted retry. A live
completion-only smoke test and the VJS 11 proceeding succeeded locally. The host
court provider is not yet provisioned.

## Activation criteria

### Isolated verification runner

The runner exports the exact committed Git blobs without export-ignore, export-subst,
checkout filters or filesystem metadata. It verifies commit/tree binding, rejects
symlinks and submodules pending separate support, and limits archive/object sizes.
Each check gets a fresh container with no network, no capabilities, no Docker socket,
no host writes, a read-only root filesystem, bounded memory/CPU/processes and an
unprivileged UID. Executable temporary storage is necessary for real hook/proof tests;
it is disposable and cannot write the host installation. Container cleanup runs on
ordinary failure/timeouts; an interrupted supervisor must reconcile leftover jobs.

`sandbox-entry.sh` is built into an image selected by immutable image ID. The reviewed
release supplies the dependency lock, compilation profile and regression tests.
Candidate tests/configuration cannot replace that suite. Dependency or kernel-pin changes
require a newly reviewed runtime release. Only the boundary phase receives a private
hashed register; it executes the installed scanner in Python isolated mode. Logs are
retained as private evidence, with successful observations bound to the exact update,
image and input archive. The governance phase explicitly refuses clearance until the
substantive migration evaluator is commissioned; changing inventory statuses alone
cannot manufacture a passing result.

`checkWorker.ts` takes one fixed check name and a bounded update on stdin. Its settings
come only from `/etc/vjs-publication/checker.json`. `checkClient.ts` invokes the fixed
root-owned helper with a minimal environment; it sends no signing key, arbitrary
command, mount, image or runtime configuration. `install-check-worker.sh` installs
only that narrowly scoped sudo entry. The checker account must remain outside the
Docker group. This separates candidate execution from the signing process, with the
host administrator, Docker and host kernel still in the trusted boundary.

The checker installer takes four arguments: reviewed revision, immutable image ID,
private preservation-bundle path, and its canonical JSON SHA-256 digest. The bundle
must already be under protected root-owned custody. The installer validates and
snapshots it, rejects unprotected existing destinations, stages complete settings,
and selects those settings only after the referenced inputs exist. Preservation
evidence is provisioned only for the governance phase; it supplies no publication
permission and does not waive the substantive migration checks.

The container was exercised on the protected host against reviewed release `61e85c4`:
129 tests passed, and the installed release passed Lean proof replay; governance and the 16 existing privacy findings
blocked clearance. These results establish a runner checkpoint, not authority to
publish or evidence that the unresolved migration requirements are satisfied.

Keep containment until the isolated publisher, trusted receipt producers and GitHub
integration are deployed; the migration inventory's unresolved requirements are settled;
the boundary audit is resolved; and real remote tests demonstrate all negative cases plus
one exact authorized update. Verify that a candidate editing its tests, policy, checker or
workflow cannot supply its own clearance. Verify missing tools, credentials and unavailable
services deny publication. Record the protected versions and evidence before enabling the
sole publisher identity. No green CI badge or local merge substitutes for these checks.

## Publisher process entry point

`dist/publication/publisherService.js` connects the protected GitHub App broker and
Git transport to `publish()` and its Lean admission gate. Invoke it with no arguments
and send one signed envelope on stdin (maximum 64 KiB). It reads only
`/etc/vjs-publication/publisher.json`; callers cannot supply a policy or destination.
The strict settings contain `version: 1`, a non-root numeric `uid`, the existing
publication `policy`, absolute `mirror` and `keyFile` paths, and `app` settings
(`clientId`, `installationId`, `repositoryId`, optional `workflows`). Repository and
protected refs come exclusively from the policy.

The root-owned configuration, mirror and Lean installation must have protected
ancestors and no symlinks or group/other write permissions. State and key paths may
be owned by root or the configured publisher; their terminal permissions must be
private. The process must run as that publisher UID. The mirror must already contain
the exact candidate objects; the service does not run candidate code or import an
untrusted checkout. Its launcher must supply a trusted executable search path and
environment. The GitHub key is checked and read only after kernel admission consumes
the permit. Failures report no key or provider details and never claim publication.
An uncertain write requires remote reconciliation and a new permit.

This entry point is not installed or enabled yet. Root must provision protected
settings, keys, state and an isolated launcher as part of commissioning. Library and
entry-point tests do not establish live GitHub admission; canonical containment
remains in force.

After independent commissioning, the administrator can run
`scripts/publication/install-publisher.sh <reviewed-commit>`. It refuses missing or
unprotected settings, a wrong service UID, an absent authority pin, policy/verifier
drift, or missing private state/key paths. It installs one root-owned command and
an exact no-argument sudo rule for `vjs-issuer`; candidate identities receive no rule.
The command switches to `vjs-publisher`, clears the inherited environment (including
Node and Git overrides), uses a fixed executable and Lean search path, sets a private
umask and enforces a 120-second deadline with forced termination after ten more seconds.
Only the signed envelope arrives through stdin. The installer does not create keys,
change repository rules or waive any commissioning requirement. It has not been run
on the production host.

Historical checkpoint: release `74b3bfc` was installed read-only on Balmoral, including recoverable Jev
qualification, the GitHub App broker, publisher entry point and launcher installer.
Installation passed TypeScript, all 181 tests, Lean build and proof replay. All four
roles passed installation-write, cross-role directory and Docker-socket checks;
the installed verifier denied a missing permit. Protected publisher settings,
`publish-one` and its sudo rule are absent. The checker worker still points to its
previous `61e85c4` release; the new archive does not silently replace that worker or
its independent-check evidence. No publisher or GitHub bypass has been enabled.

The selected checker is now reviewed release `b6a3f9c`, with a pinned private
preservation bundle. It passed 604 host tests, TypeScript, Lean build and proof
replay. Five invalid installer inputs left live state unchanged; the valid input
installed successfully. All four service roles were denied direct bundle access.
The isolated container using the selected settings passed preservation and still
denied complete governance clearance. Court, issuer and publisher settings and the
publisher launcher remain absent. These checks do not authorize publication.


## Historical assent verification duty

Verified first-instance ruling **[2026] VJS 15** establishes the verification-duty
standard for retained historical V2 records. Each declared assent must resolve to
recorded sovereign assent or a standing-bounded route; a declaration or byte-exact
copy alone is insufficient. Correctable defects of validly assented records route
for correction, while constitutive failures are not cured by preservation or assent.
This ruling supplies no publication permission and does not commission the substantive
checker. Its implementation and independent evidence remain outstanding; the current
governance worker continues to withhold clearance.

## Historical assent audit component

`src/publication/historicalAssent.ts` implements only the committed historical
source limb of the archived V2 assent resolver. Its inventory and digest must be
selected from a reviewed Git snapshot outside the candidate; an arbitrary archive
or candidate-supplied source commit cannot establish that trust. The audit reports
per-record resolution and duplicate declarations, preserving explicit unresolved
digest pointers. It always reports `constitutiveValidityAssessed: false`,
`assentCertified: false`, and `publicationAuthorized: false`.

The private pre-migration snapshot at `cfc07ceb1c3d5f157b4dd1a3db484e8de2f0256a`
contains 227 lawpack files, with no tracked files under `.vjs/orders/` or
`.vjs/court/`. Its 171 governed records yield 113 resolved and 58 unresolved
declarations. These counts do not classify every unresolved item as an invalid
enactment: historical record status and constitutive validity still need assessment.
This audit is not wired into the protected governance worker and does not remove
its commissioning guard or the canonical publication freeze.

A subsequent native-loader inventory under the pinned Rust 1.95.0 toolchain
classifies the 58 unresolved entries more precisely: 56 have no assent declaration,
two explicitly declare pending assent, and seven have draft status. Of those 58,
34 are loaded by the historical kernel and 24 are not. These overlapping counts
describe records, not validity decisions. In particular, neither missing assent
fields nor exclusion from the loader alone establishes an exemption or invalidity.
The standing verification-duty interpretation still needs to be applied to these
record classes before substantive clearance (record/0132.md).

Verified **[2026] VJS 16** resolves the narrower loader-membership issue: inclusion
or exclusion is a diagnostic and by itself establishes neither legal force nor
exemption from VJS 15's assent-verification duty. No individual historical record
was decided and no publication permission issued. The earlier compound
classification submission remains pending after bounded opinion-length failures;
its drafts are not authority. The substantive checker remains uncommissioned.

Verified **[2026] VJS 17** supplies the legal-role classification standard. The
checker must affirmatively establish from original records and applicable authority
whether a record claims binding force. Genuine unpromulgated drafts and evidential
supporting/provenance documents may be retained without their own assent resolution;
force-claiming records remain subject to VJS 15. Missing declarations alone settle
neither direction. This standard does not classify any individual historical record
or grant a permit; per-record application remains outstanding.

Verified **[2026] VJS 18** applies that standard to seven complete, source-pinned
draft exhibits. It classifies each as an unpromulgated draft claiming no current
binding V2 force, relying on express disclaimers and future commencement conditions.
The private disposition manifest binds exhibit identities and original byte hashes
to the verified ruling and case packet. Those seven legal-role classifications do
not certify the remaining records or commission the protected checker. Retention
as evidence still does not authorize publication.

Verified **[2026] VJS 19** classifies twelve assent/construction provenance exhibits
as evidential records, while requiring further tracing of weaker assent claims and
digest verification of express-word events. The private exhibit manifest retains
the separate conditions for construction, void-draft evidence, unpublished text,
late registration and a reserved premise. Classification of these records does
not certify the events they describe or validate their referenced instruments.
Those conditions remain open; no governance clearance or permit follows.

The four unpublished instrument texts have since been recovered from scoped local
Git history. All four original byte sequences at a common historical commit match
their recorded instrument digests exactly. They remain in a separate immutable
private archive with source/blob witnesses; no original text was added to public
files. This completes the missing-byte comparison for those four exhibits, not
certification of their assent events or enactment validity. Altered and omitted
archive entries fail verification (record/0139.md). Protected checker integration
and the remaining VJS 19 tracing duties are still outstanding.

Verified **[2026] VJS 20–21** classify the nineteen unresolved invariant records
as implementations of their supplied operative authority, without separate force
claims on the reviewed bytes. The rulings rely on substantive comparison with
complete basis records, not loader membership or absent declarations. Their private
manifests bind each invariant and basis file to the source and verified disposition.
An invariant later shown to exceed its basis remains subject to VJS 15. Other
record classes and protected substantive-checker integration remain unresolved;
these rulings grant no publication permission.

Verified **[2026] VJS 22–23** classify nine decision records and five non-draft
specifications as implementing choices or indexes within their supplied authority.
Their exact source and basis records are bound privately to the rulings. An excess
over the reviewed bases remains subject to VJS 15; no general validation of every
referenced authority or publication permission follows. Together with the earlier
cohorts, these dispositions cover the legal roles of 52 of the 58 initially
unresolved records. Six records, separate provenance-verification duties and
protected checker integration remain outstanding.

Verified **[2026] VJS 24–25** classify the subscriber registry as implementing
system data and both Gazette files as presentation or archival evidence. The
private disposition pins the three complete exhibits and their supplied bases.
VJS 25 expressly leaves the underlying indexed instruments' assent-resolution
duties open. These rulings bring legal-role coverage to 55 of the original 58
entries; two commencement records and one licence provenance record remain.
They do not certify those records' assertions, qualify Jev, commission the
protected checker or authorize publication.

Verified **[2026] VJS 26–28** classify the licence provenance and both commencement
records as evidence of external or antecedent events and implementation, without
independent force claims. This completes legal-role classification of the original
58 unresolved entries. The rulings preserve authentication of the holder statement,
resolution of the commencement assent event and assent verification for every
instrument recorded as lodged. This is not general governance clearance.

Exact Bill 32 and Framework texts matching the recorded assent digests were
recovered from local Git history and preserved privately with both cited assent
records. The final archived Bill 32 copy has a different digest following an earlier
terminology edit; that copy and the mismatch remain preserved. The historical
LICENSE bytes also match their recorded digest. Byte fidelity does not authenticate
assent or commencement. Two combined commencement attempts failed the word limit;
their pending results remain private, and the separate verified rulings preserve
the full evidential context. Jev qualification and protected publication remain open.

## Reviewed archive installation guard

Protected release `fe8a7dac79b8998efc30fc1ca0d2c8fd8252021a` contains the
guarded `scripts/publication/install-reviewed-release.sh` and its adjacent
`check-release-archive.py`. Use that installed pair for subsequent reviewed
releases, rather than historical unguarded installers. It rejects private runtime,
Git metadata and unsafe archive structure before staging. Preparing an archive
must explicitly exclude tracked `.court` and `.codex` files and verify retained
Git blobs; `.gitignore` does not exclude already tracked files from `git archive`.
The guard supplements independent review and does not grant publication authority.
This release is available read-only, with 649 host tests and isolation checks
passed. It has not replaced the selected checker or enabled the publisher.

## Refreshed candidate protected checks

Candidate `a2d18f4` on canonical base `9d46f22` now passes the independent
boundary, TypeScript, Lean, proof replay, enforcement and regression checks using
reviewed release `fe8a7da`. All 649 tests passed in the isolated sandbox. The first
test attempt timed out at 180 seconds; the retained retry completed in 196 seconds
under a 600-second commissioning-only ceiling. Live checker settings are unchanged;
the result does not claim the current 180-second production ceiling is sufficient.

Protected preservation accepts its pinned bundle and rejects wrong-pin and
missing-marker variants. The private source remains inaccessible to all four
service roles. These are preservation and technical-check results, not substantive
governance clearance: that check still rejects the candidate. No publication permit
has issued, no publisher was enabled, and canonical refs remain frozen. See
record/0129.md; exact reports and the failed attempt remain in private custody.

## Branch consolidation

The intended branch set is `main`, `v1`, `v2`, and `vjs-canonical` (V3).
The local checkout now uses that set; ongoing V3 work is on `vjs-canonical`.
Remote obsolete branches were retained under `archive/branches/2026-09-23/*`
tags before their names were removed. The protected remote `canon` is the one
remaining extra branch. It contains eight commits absent from the current V3
checkout, including overlapping VJS 11–15 citations, and must be reconciled or
explicitly disposed of through the protected path before deletion. Its tip is
also archived. The remote `vjs-canonical` remains at its earlier commit: renaming
the local work branch did not publish V3 or confer a publication permit.

`src/publication/historicalRoleBindings.ts` now validates the private legal-role
bundle against an externally selected digest, deriving its coverage from the
historical assent audit rather than trusting a supplied count. It checks complete
source, basis, packet and standing-ruling bindings and retains conditions verbatim.
The actual 58-record bundle passes. This is a binding audit, not a semantic review
of annotations or independent proof replay, and it grants no governance clearance.
Its private bundle must be selected through protected commissioning before a worker
can rely on it; the existing substantive-governance refusal remains in force.

Version-three preservation bundles can now carry the historical role evidence
inside the protected outer digest. The governance worker checks that the court
snapshot and complete historical lawpack match the preservation source before
running the binding audit. Its output contains counts and digest references only.
Version-two bundles remain supported and report `historicalRoles: null`; they do
not acquire a role-audit claim. Neither version clears substantive governance.
The new path is implemented and tested locally, not yet selected on the host.

The refreshed local candidate is `83802d3`, prepared from source `310dc62` for
`refs/heads/vjs-canonical` on observed base `ebf34d7`. Its 865 public files passed
672 tests, TypeScript, boundary scanning, Lean build and proof replay. The
version-three preservation bundle checks all 58 role bindings against the same
source and court snapshot. The export passes the private-path archive guard and
is retained with a verified self-contained commit bundle. This candidate replaces
the earlier prepared target for commissioning purposes; earlier evidence remains
retained. The host verification below supersedes its local-only status; it has
not been permitted or published.

## Refreshed role candidate host verification

Reviewed release `83802d3` is installed read-only on Balmoral without selecting
it for live services. Its isolated boundary, TypeScript, Lean build, proof replay,
enforcement and regression checks all pass: 672 tests across 53 files. The test
phase took 217 seconds under an ephemeral 600-second commissioning ceiling;
the live checker remains unchanged at 180 seconds.

The pinned preservation bundle passes with all 58 historical role bindings;
wrong-pin and missing-marker variants fail. All four service roles remain unable
to read the private original bundle. An initial probe failed on public archive
permissions before verification; that attempt and the corrected results are
retained privately. Substantive governance still rejects the candidate, as
required. No permit, live service switch or canonical publication occurred.
