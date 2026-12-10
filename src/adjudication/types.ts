import { z } from 'zod';
import crypto from 'node:crypto';

export const Id = z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/).refine(s => !['constructor', 'prototype', '__proto__'].includes(s));
const Evidence = z.object({ id: Id, kind: z.enum(['tool-result', 'artifact', 'grant', 'condition', 'statement']), content: z.string().min(1), source: z.string().min(1) }).strict();
const Position = z.object({ argument: z.string(), evidenceIds: z.array(Id).default([]) }).strict();
export const CasePacketSchema = z.object({
  schemaVersion: z.literal(1), question: z.string().min(1), relief: z.string().default(''), actor: z.string().nullable().default(null),
  claimant: Position.nullable().default(null), defendant: Position.nullable().default(null),
  facts: z.array(z.string()).default([]), disputedFacts: z.array(z.string()).default([]),
  evidence: z.array(Evidence).default([]), authorityRefs: z.array(z.string()).default([]),
  matter: z.string().default('adhoc'), resubmissionOf: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict().superRefine((p, ctx) => {
  const ids = new Set(p.evidence.map(e => e.id));
  if (ids.size !== p.evidence.length) ctx.addIssue({ code: 'custom', message: 'Duplicate evidence ID' });
  for (const party of [p.claimant, p.defendant]) for (const id of party?.evidenceIds ?? [])
    if (!ids.has(id)) ctx.addIssue({ code: 'custom', message: `Unknown evidence reference: ${id}` });
});
export type CasePacket = z.infer<typeof CasePacketSchema>;

export const QuestionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('choice'), instructions: z.string().min(1), criteria: z.record(Id, z.string().min(1)).refine(v => Object.keys(v).length >= 2 && Object.keys(v).length <= 255) }).strict(),
  z.object({ type: z.literal('noul'), instructions: z.string().min(1) }).strict(),
  z.object({ type: z.literal('score'), instructions: z.string().min(1), criteria: z.array(z.string().min(1)).min(2).max(10) }).strict(),
]);
export type Question = z.infer<typeof QuestionSchema>;
const probabilities = z.record(z.number().finite().min(0).max(1));
export const AnswerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('choice'), choice: z.string(), confidence: z.number().finite().min(0).max(1), probabilities }).passthrough(),
  z.object({ type: z.literal('noul'), noul: z.number().finite().min(0).max(1) }).passthrough(),
  z.object({ type: z.literal('score'), score: z.number().finite().min(0), confidence: z.number().finite().min(0).max(1), probabilities }).passthrough(),
]);
export type Answer = z.infer<typeof AnswerSchema>;
export const Families = z.enum(['completion', 'scope', 'conditions']);
export type Family = z.infer<typeof Families>;
const target = z.string().regex(/^(?:[a-z][a-z0-9_-]*|@refer|@evidence|@decide:[a-z_]+)$/);
export const ProcedureSchema = z.object({
  id: Id, version: z.number().int().positive(), family: Families, contractHash: z.string(), root: Id,
  threshold: z.number().min(0.5).max(1),
  nodes: z.array(z.object({ id: Id, question: QuestionSchema, dependencies: z.array(Id).default([]),
    evidenceKinds: z.array(Evidence.shape.kind).default([]), edges: z.record(target),
  }).strict()).min(1).max(512),
}).strict();
export type Procedure = z.infer<typeof ProcedureSchema>;

export const PolicySchema = z.object({ maxRounds: z.number().int().positive().default(6), deadlineMs: z.number().int().positive().default(10000),
  concurrency: z.number().int().min(1).max(4).default(4), maxRequestBytes: z.number().int().min(1024).max(60000).default(30000),
  schedule: z.enum(['broad', 'lazy']).default('broad'),
  // How confident the intake classification must be before a family is chosen.
  // Part of the policy (and therefore of every binding), so a decision model
  // with a different confidence scale cannot silently reuse another's.
  intakeThreshold: z.number().min(0.5).max(1).default(0.9),
  referralTraceEncoding: z.enum(['shared-state-v1','shared-authority-v2','trace-findings-v3']).optional(),
}).strict();
export type Policy = z.infer<typeof PolicySchema>;
export const DEFAULT_POLICY = PolicySchema.parse({});
export const DecisionTraceSchema = z.object({
  id: z.string(), packetHash: z.string(), procedureHash: z.string(), model: z.string(), policy: PolicySchema,
  startedAt: z.string(), elapsedMs: z.number(), inputTokens: z.number(), initialRounds: z.number().int().nonnegative().default(0), rounds: z.number(), path: z.array(z.string()),
  entries: z.array(z.object({ node: z.string(), round: z.number(), inputHash: z.string(), questionHash: z.string(),
    state: z.unknown(), question: QuestionSchema.optional(), answer: AnswerSchema, active: z.boolean(), ms: z.number() })),
  outcome: z.string(), reason: z.string(),
});
export type DecisionTrace = z.infer<typeof DecisionTraceSchema>;
export const AdjudicationResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('resolved'), method: z.enum(['precedent', 'mechanical', 'jev', 'traditional']), ruling: z.unknown(), verified: z.literal(true), key: z.string(), trace: z.string().optional() }),
  z.object({ status: z.literal('needs_evidence'), key: z.string(), requestId: z.string(), missing: z.array(z.string()), verified: z.literal(false), method:z.enum(['mechanical','jev']), trace:z.string().optional() }),
  z.object({ status: z.literal('pending'), key: z.string(), reason: z.string(), verified: z.literal(false), method:z.enum(['jev','traditional']), trace:z.string().optional() }),
  z.object({ status: z.literal('instrument_required'), key: z.string(), reason: z.string(), verified: z.literal(false), method:z.enum(['mechanical','jev']), trace:z.string().optional() }),
]);
export type AdjudicationResult = z.infer<typeof AdjudicationResultSchema>;

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).filter(([,v]) => v !== undefined).sort(([a],[b]) => a<b?-1:a>b?1:0).map(([k,v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}
export const hash = (value: unknown): string => crypto.createHash('sha256').update(canonical(value)).digest('hex');
export function substantive(packet: CasePacket) {
  const { matter, resubmissionOf, ...data } = packet;
  return { ...data, evidence: [...data.evidence].sort((a,b) => a.id<b.id?-1:a.id>b.id?1:0), authorityRefs: [...data.authorityRefs].sort() };
}
