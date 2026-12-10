/- Publication admission is distinct from the change-content gate. Crypto, clock,
Git object extraction and protected policy storage are explicit trusted inputs.
The executable decision below is also the object of the theorems. -/
namespace Vjs.Publication

structure Update where
  repository : String
  refName : String
  base : String
  head : String
  tree : String
  policy : String
  verifier : String
  deriving DecidableEq, Repr

structure Permit where
  update : Update
  issuedAt : Nat
  expiresAt : Nat
  deriving Repr

structure Evidence where
  signatureValid : Bool
  authorityVerified : Bool
  checksVerified : Bool
  fresh : Bool
  fastForward : Bool
  deriving Repr

inductive Denial where
  | missingPermit | signature | authority | checks | replayOrRevocation
  | nonFastForward | binding | lifetime
  deriving DecidableEq, Repr

/-- No alternate implementation: the host evaluates this function through Lean. -/
def admit (u : Update) (p : Option Permit) (e : Evidence) (now maxLifetime : Nat) : Option Denial :=
  match p with
  | none => some .missingPermit
  | some p =>
    if !e.signatureValid then some .signature
    else if !e.authorityVerified then some .authority
    else if !e.checksVerified then some .checks
    else if !e.fresh then some .replayOrRevocation
    else if !e.fastForward then some .nonFastForward
    else if p.update != u then some .binding
    else if !(p.issuedAt ≤ now && now < p.expiresAt &&
              p.issuedAt < p.expiresAt && p.expiresAt - p.issuedAt ≤ maxLifetime)
      then some .lifetime
    else none

theorem missing_denied (u e now ttl) :
    admit u none e now ttl = some .missingPermit := rfl

theorem admitted_is_bound (u p e now ttl) (h : admit u (some p) e now ttl = none) :
    p.update = u := by
  simp only [admit] at h
  split at h <;> simp_all
  split at h <;> simp_all
  split at h <;> simp_all
  split at h <;> simp_all
  split at h <;> simp_all
  split at h <;> simp_all

theorem invalid_signature_denied (u p e now ttl) (h : e.signatureValid = false) :
    admit u (some p) e now ttl = some .signature := by simp [admit, h]

theorem revoked_denied (u p e now ttl) (sig : e.signatureValid = true)
    (authority : e.authorityVerified = true) (checks : e.checksVerified = true)
    (fresh : e.fresh = false) :
    admit u (some p) e now ttl = some .replayOrRevocation := by
  simp [admit, sig, authority, checks, fresh]

theorem admitted_requires_checks (u p e now ttl)
    (h : admit u (some p) e now ttl = none) : e.checksVerified = true := by
  simp only [admit] at h
  split at h <;> simp_all
  split at h <;> simp_all
  split at h <;> simp_all

theorem admitted_requires_authority (u p e now ttl)
    (h : admit u (some p) e now ttl = none) : e.authorityVerified = true := by
  simp only [admit] at h
  split at h <;> simp_all
  split at h <;> simp_all

end Vjs.Publication
