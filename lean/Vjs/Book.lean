/-
GENERATED from .justice/book.json by src/kernel/book.ts — do not edit (CLAUDE.md 5e).
The build is the enactment (§21.5): if book_lawful fails to compile, the enactment
never happened.
-/
import Vps.Legitimacy
import Vps.Proofs

namespace Vjs
open Vps

/-- [2026] VJS 5 — Gate Integrity Act. The gate protects itself: its hook changes only by a lawful superseding enactment shipping with the change. -/
def actGateIntegrity : Instrument :=
  { cite := ⟨2026, 5⟩
  , kind := .statute
  , rule := .pathForbidden "gate/"
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 4 — Record Discipline Act. The prose mirror of the law changes only alongside a record entry. -/
def actRecordDiscipline : Instrument :=
  { cite := ⟨2026, 4⟩
  , kind := .statute
  , rule := .recordRequired "law/"
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 3 — Citator Integrity Act. The citator is the memo table res judicata reads. A ruling missing from it is a question open to being decided twice, so changing it by hand requires saying why. Enacted after a silent corruption of exactly this kind on 2026-08-23. -/
def actCitatorIntegrity : Instrument :=
  { cite := ⟨2026, 3⟩
  , kind := .statute
  , rule := .recordRequired ".justice/INDEX.md"
  , entrenched := true
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 2 — Judgment Integrity Act. A judgment may not be altered without a record entry explaining why. Rulings filed by the court write their own record and pass without ceremony; only hand edits are denied. -/
def actJudgmentIntegrity : Instrument :=
  { cite := ⟨2026, 2⟩
  , kind := .statute
  , rule := .recordRequired ".justice/judgments/"
  , entrenched := true
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 6 — Ruling on op:boltrig:dev-egress-loopback. Filed from case boltrig (first-instance). Payload in .justice/judgments/. -/
def ruling2026N6 : Instrument :=
  { cite := ⟨2026, 6⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 7 — Ruling on model:2026-08-23-court-client-proof:reviewer:shape. Filed from case 2026-08-23-court-client-proof (first-instance). Payload in .justice/judgments/. -/
def ruling2026N7 : Instrument :=
  { cite := ⟨2026, 7⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 8 — Ruling on model:2026-08-23-court-client-proof:auditrequirement:shape. Filed from case 2026-08-23-court-client-proof (first-instance). Payload in .justice/judgments/. -/
def ruling2026N8 : Instrument :=
  { cite := ⟨2026, 8⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 9 — Ruling on model:2026-08-23-court-client-proof:predicate:meetsAuditRequirement. Filed from case 2026-08-23-court-client-proof (first-instance). Payload in .justice/judgments/. -/
def ruling2026N9 : Instrument :=
  { cite := ⟨2026, 9⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 10 — Ruling on interpret:09dcf6bd. Filed from case 2026-08-23-court-client-proof (first-instance). Payload in .justice/judgments/. -/
def ruling2026N10 : Instrument :=
  { cite := ⟨2026, 10⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 11 — Ruling on publication-recovery-private-projection-v1. Filed from case adhoc (first-instance). Payload in .justice/judgments/. -/
def ruling2026N11 : Instrument :=
  { cite := ⟨2026, 11⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 12 — Scoped publication competence. Records sovereign adoption of the publication authority restoration proposal. Resolves the SPEC-LAW publication and public/private boundary deferral only for wlilley93/vibe-justice-system main, canon and vjs-canonical refs. First instance decides exact updates autonomously. Independent governance, boundary, tests, proof and enforcement checks cannot be waived. VJS 11 identity-preservation conditions remain. No publication permit or lifting of containment is granted. -/
def publicationCompetence2026 : Instrument :=
  { cite := ⟨2026, 12⟩
  , kind := .statute
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 13 — Ruling on publication-recovery-private-archived-media-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N13 : Instrument :=
  { cite := ⟨2026, 13⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 14 — Ruling on publication-recovery-historical-opinion-custody-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N14 : Instrument :=
  { cite := ⟨2026, 14⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 15 — Ruling on publication-recovery-assent-verification-contract-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N15 : Instrument :=
  { cite := ⟨2026, 15⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 16 — Ruling on publication-recovery-loader-membership-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N16 : Instrument :=
  { cite := ⟨2026, 16⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 17 — Ruling on publication-recovery-historical-legal-role-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N17 : Instrument :=
  { cite := ⟨2026, 17⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 18 — Ruling on publication-recovery-seven-draft-roles-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N18 : Instrument :=
  { cite := ⟨2026, 18⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 19 — Ruling on publication-recovery-assent-provenance-roles-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N19 : Instrument :=
  { cite := ⟨2026, 19⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 20 — Ruling on publication-recovery-invariant-roles-first-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N20 : Instrument :=
  { cite := ⟨2026, 20⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 21 — Ruling on publication-recovery-invariant-roles-second-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N21 : Instrument :=
  { cite := ⟨2026, 21⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 22 — Ruling on publication-recovery-decision-roles-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N22 : Instrument :=
  { cite := ⟨2026, 22⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 23 — Ruling on publication-recovery-spec-roles-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N23 : Instrument :=
  { cite := ⟨2026, 23⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 24 — Ruling on publication-recovery-federation-role-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N24 : Instrument :=
  { cite := ⟨2026, 24⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 25 — Ruling on publication-recovery-gazette-roles-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N25 : Instrument :=
  { cite := ⟨2026, 25⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 26 — Ruling on publication-recovery-licence-provenance-role-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N26 : Instrument :=
  { cite := ⟨2026, 26⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 27 — Ruling on publication-recovery-commencement-first-role-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N27 : Instrument :=
  { cite := ⟨2026, 27⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 28 — Ruling on publication-recovery-commencement-second-role-v1. Filed from case publication-recovery (first-instance). Payload in .justice/judgments/. -/
def ruling2026N28 : Instrument :=
  { cite := ⟨2026, 28⟩
  , kind := .ruling
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 29 — Publication Recovery Consolidation Act 2026. Consolidates and supersedes [2026] VJS 11 and 13-28: projection conditions, retention duty, assent resolution and source of force. -/
def publicationRecoveryConsolidation2026 : Instrument :=
  { cite := ⟨2026, 29⟩
  , kind := .statute
  , rule := .recordRequired ".court/original-archives"
  , entrenched := false
  , supersedes := [⟨2026, 11⟩, ⟨2026, 13⟩, ⟨2026, 14⟩, ⟨2026, 15⟩, ⟨2026, 16⟩, ⟨2026, 17⟩, ⟨2026, 18⟩, ⟨2026, 19⟩, ⟨2026, 20⟩, ⟨2026, 21⟩, ⟨2026, 22⟩, ⟨2026, 23⟩, ⟨2026, 24⟩, ⟨2026, 25⟩, ⟨2026, 26⟩, ⟨2026, 27⟩, ⟨2026, 28⟩]
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 30 — Matter-First Act 2026. Machinery questions are legislated, not litigated: the intake classifies them and the filing path refuses them as rulings. -/
def matterFirst2026 : Instrument :=
  { cite := ⟨2026, 30⟩
  , kind := .statute
  , rule := .free
  , entrenched := false
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- [2026] VJS 31 — Filed Record Non-Blocking Act 2026. No subordinate validation may void, exclude or block a filed record; a defect is surfaced, flagged and routed for correction. Withholding publication clearance is not voiding the record. -/
def filedRecordNonBlocking2026 : Instrument :=
  { cite := ⟨2026, 31⟩
  , kind := .statute
  , rule := .free
  , entrenched := true
  , supersedes := []
  , authority := .derived ⟨2026, 1⟩ }

/-- **This jurisdiction's sovereign digest** -- the sha256 of law/genesis.md.
    The engine is a pinned dependency and contributes no digest of its own; this is
    the only thing this repository adds to legitimacy. Changing it is an Article 10
    amendment, which forces every proof below to be re-established. -/
def digest : String := "sha256:c07a29e3b65699dd19a71f9a9c5b98fb67008d9f5b7eef38ce0a0d4558e846bf"

/-- The book, newest first. -/
def theBook : List Instrument :=
  [filedRecordNonBlocking2026, matterFirst2026, publicationRecoveryConsolidation2026, ruling2026N28, ruling2026N27, ruling2026N26, ruling2026N25, ruling2026N24, ruling2026N23, ruling2026N22, ruling2026N21, ruling2026N20, ruling2026N19, ruling2026N18, ruling2026N17, ruling2026N16, ruling2026N15, ruling2026N14, ruling2026N13, publicationCompetence2026, ruling2026N11, ruling2026N10, ruling2026N9, ruling2026N8, ruling2026N7, ruling2026N6, actJudgmentIntegrity, actCitatorIntegrity, actRecordDiscipline, actGateIntegrity, genesisInstrument digest]

/-- The book's legitimacy is a compile-time theorem (§21.5). -/
theorem book_lawful : Lawful digest theBook :=
  Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact (Lawful.enact Lawful.genesis (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)) (by decide) (by decide)

/-- info: 'Vjs.book_lawful' does not depend on any axioms -/
#guard_msgs in
#print axioms book_lawful

/-- The gate as deployed: the compiled book applied to facts. -/
def gate (f : Facts) : Verdict :=
  decideVerdict theBook f

end Vjs
