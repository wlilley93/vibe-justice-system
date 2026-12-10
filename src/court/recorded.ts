import { OPINION_WORD_LIMIT, wordCount } from "./opinion.js";
/** A recorded (court-file) decision on the docket. The opinion limit (SPEC-LAW §14) applies to ruling + reasoning;
 * a long decision is never cut mid-sentence: the ruling keeps its leading whole sentences within the limit and the
 * full text is kept in the facts (the record) and the readable judgment. */
export function recordedOpinion(decision: string, ruledBy: string): { ruling: string; reasoning: string; shortened: boolean } {
  const short = `Recorded decision (ruled by ${ruledBy}).`;
  const long = `Recorded decision (ruled by ${ruledBy}); the full decision is in the record facts and the readable judgment.`;
  if (wordCount(decision) + wordCount(short) <= OPINION_WORD_LIMIT) return { ruling: decision, reasoning: short, shortened: false };
  const budget = OPINION_WORD_LIMIT - wordCount(long);
  const sentences = decision.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/gu) ?? [decision];
  let ruling = "";
  for (const s of sentences) { const next = (ruling + " " + s.trim()).trim(); if (wordCount(next) > budget) break; ruling = next; }
  if (!ruling) ruling = "The decision is recorded in full in the record facts and the readable judgment.";
  return { ruling, reasoning: long, shortened: true };
}
