// §11.5: First Instance (automated) + Appeal (three personas + synthesis).
import fs from "node:fs";
import { z } from "zod";
import type { Config, LLMProvider } from "../llm/provider.js";
import { completeJson } from "../llm/json.js";
import { renderPrompt } from "../prompts.js";
import { justice } from "../paths.js";
import { APPEAL_PERSONAS } from "./personas.js";
import {OPINION_WORD_LIMIT,opinionRepairMessage,opinionWordCount,wordCount} from './opinion.js';

const FIRuling = z.object({ ruling: z.string(), reasoning: z.string(), lawApplied: z.array(z.string()) })
  .refine(v=>opinionWordCount(v)<=OPINION_WORD_LIMIT,v=>({message:opinionRepairMessage(v)}));
export type FIRulingT = z.infer<typeof FIRuling>;

export async function firstInstance(
  provider: LLMProvider, cfg: Config, caseId: string,
  q: { key: string; text: string; facts: string }, priorRulings: string
): Promise<FIRulingT> {
  const specLaw = fs.existsSync(justice("SPEC-LAW.md")) ? fs.readFileSync(justice("SPEC-LAW.md"), "utf8") : "";
  const { system, user } = renderPrompt("judge-first-instance", {
    question: q.text, facts: q.facts, evidence: q.facts, specLaw, priorRulings
  });
  return completeJson(provider, FIRuling, {
    promptName: `judge-first-instance.${q.key.replace(/[^a-z0-9]+/gi, "-")}`,
    caseId, system, user
  }, cfg.maxJsonRepairs);
}

const AppealOut = z.object({ upheld: z.boolean(), ruling: z.string(), reasoning: z.string() })
  .refine(v=>opinionWordCount(v)<=OPINION_WORD_LIMIT,v=>({message:opinionRepairMessage(v)}));
export type AppealOutT = z.infer<typeof AppealOut>;

export async function appeal(
  provider: LLMProvider, cfg: Config, caseId: string,
  original: { citation: string; question: string; ruling: string; facts?: string; reasoning?: string; lawApplied?: string[]; trace?: string; intake?: string }, grounds: string,
  personas: string[] = APPEAL_PERSONAS
): Promise<AppealOutT> {
  const opinions: string[] = [];
  for (const persona of personas) {
    const { system, user } = renderPrompt("judge-appeal", {
      persona, citation: original.citation, question: original.question,
      ruling: original.ruling, challenge: grounds, opinions: "", record: JSON.stringify(original), evidence: original.facts ?? 'SOURCE MISSING: original evidence unavailable'
    });
    let accepted=false;
    for(let attempt=0;attempt<=cfg.maxJsonRepairs;attempt++){
      const text=await provider.complete({promptName:`judge-appeal.${persona}`+(attempt?`.repair${attempt}`:''),caseId,system,
        user:attempt?user+`\nYour previous opinion exceeded ${OPINION_WORD_LIMIT} words. Write a complete shorter opinion, preserving the disposition and decisive reasons.`:user});
      if(wordCount(text)<=OPINION_WORD_LIMIT){opinions.push(`### ${persona}\n${text}`);accepted=true;break;}
    }
    if(!accepted)throw Object.assign(new Error(`Appeal opinion exceeded ${OPINION_WORD_LIMIT} words after bounded repairs`),{code:5});
  }
  const { system, user } = renderPrompt("judge-appeal", {
    persona: "synthesis", citation: original.citation, question: original.question,
    ruling: original.ruling, challenge: grounds, opinions: opinions.join("\n\n"), record: JSON.stringify(original), evidence: original.facts ?? 'SOURCE MISSING: original evidence unavailable'
  });
  return completeJson(provider, AppealOut, { promptName: "judge-appeal.synthesis", caseId, system, user }, cfg.maxJsonRepairs);
}
