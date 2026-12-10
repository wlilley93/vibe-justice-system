import {z} from 'zod';
import {DecisionTraceSchema} from './types.js';
import {IntakeRecordSchema} from './intakeRecord.js';

/** Shared by development, accuracy collection and timed benchmark checkpoints. */
export const EvaluationDecisionSchema=z.object({
  actual:z.string(),trace:DecisionTraceSchema.optional(),intake:IntakeRecordSchema.optional(),
  model:z.string(),reason:z.string(),
}).strict();
export type EvaluationDecision=z.infer<typeof EvaluationDecisionSchema>;
