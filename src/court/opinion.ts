/** Standing SPEC-LAW §14 limits the opinion, not the submitted evidence or
 * citation metadata. Count the ruling and reasons together; never truncate them. */
export const OPINION_WORD_LIMIT=150;
export const wordCount=(text:string)=>text.trim()?text.trim().split(/\s+/u).length:0;
export const opinionWordCount=(opinion:{ruling:string;reasoning:string})=>wordCount(opinion.ruling)+wordCount(opinion.reasoning);
export const OpinionLimitMessage=`The ruling and reasoning together must contain at most ${OPINION_WORD_LIMIT} words. Preserve the disposition and decisive reasons; do not truncate a sentence.`;
export function opinionRepairMessage(opinion:{ruling:string;reasoning:string}):string {
 const ruling=wordCount(opinion.ruling),reasoning=wordCount(opinion.reasoning);
 return OpinionLimitMessage+` Your draft contains ${ruling+reasoning} words (ruling ${ruling}, reasoning ${reasoning}), exceeding the limit by ${Math.max(0,ruling+reasoning-OPINION_WORD_LIMIT)}. Rewrite the complete judgment targeting 60 words for the ruling and 40 for the reasoning. Preserve every decisive condition and use authority citations without restating the submitted facts. These targets are drafting guidance; the combined hard limit remains 150 words.`;
}
export function assertOpinionLength(opinion:{ruling:string;reasoning:string}):void {
 if(opinionWordCount(opinion)>OPINION_WORD_LIMIT)throw new Error(OpinionLimitMessage);
}
