import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AnswerSchema, type Answer, type Question } from './types.js';

export interface DecisionClient {
  model: string;
  ask(state: unknown, questions: Record<string, Question>, signal: AbortSignal): Promise<{ model: string; answers: Record<string, Answer>; inputTokens: number; ms: number }>;
}
export async function abortable<T>(operation:Promise<T>,signal:AbortSignal):Promise<T>{
  signal.throwIfAborted();
  let onAbort:()=>void=()=>{};
  const aborted=new Promise<never>((_,reject)=>{onAbort=()=>reject(new Error('Jev execution deadline exceeded'));signal.addEventListener('abort',onAbort,{once:true});});
  try{return await Promise.race([operation,aborted]);}finally{signal.removeEventListener('abort',onAbort);}
}
export function validateAnswer(question: Question, input: unknown): Answer {
  const a = AnswerSchema.parse(input);
  if (a.type !== question.type) throw new Error('Answer primitive mismatch');
  if (a.type === 'noul') return a;
  const keys = question.type === 'choice' ? Object.keys(question.criteria) : (question as Extract<Question,{type:'score'}>).criteria.map((_,i) => String(i));
  if (Object.keys(a.probabilities).length !== keys.length || keys.some(k => !Object.hasOwn(a.probabilities,k))) throw new Error('Invalid answer domain');
  const sum = Object.values(a.probabilities).reduce((x,y) => x+y,0);
  if (Math.abs(sum-1) > 0.02) throw new Error('Invalid probability distribution');
  if (a.type === 'choice' && (!keys.includes(a.choice) || a.probabilities[a.choice] < Math.max(...Object.values(a.probabilities)))) throw new Error('Invalid selected choice');
  if (a.type === 'score') {
    const expectation = keys.reduce((sum,k) => sum + Number(k)*a.probabilities[k],0);
    if (a.score > keys.length-1 || Math.abs(expectation-a.score) > 0.03) throw new Error('Score does not match distribution');
  }
  return a;
}

export function loadJevKey(): string {
  if (process.env.TYPESAFE_API_KEY) return process.env.TYPESAFE_API_KEY;
  const text = fs.readFileSync(path.join(os.homedir(),'.config/typesafe/jev-ai.env'),'utf8');
  const match = text.match(/^(?:export\s+)?TYPESAFE_API_KEY=(.*)$/m);
  if (!match) throw new Error('TYPESAFE_API_KEY is missing');
  return match[1].trim().replace(/^["']|["']$/g,'');
}
export const isPinnedModel = (model: string) => /^jev-\d+\.\d+\.\d+$/.test(model);
export function jevClient(model: string, request: typeof fetch = fetch): DecisionClient {
  return { model, async ask(state, questions, signal) {
    const start = performance.now();
    const response = await request('https://api.typesafe.ai/v1/systemone', {
      method: 'POST', headers: { Authorization: 'Bearer '+loadJevKey(), 'Content-Type':'application/json' },
      body: JSON.stringify({ model, state, questions }), signal,
    });
    // Never include provider bodies/headers in errors: they can contain submitted data.
    if (!response.ok) throw new Error('Jev HTTP '+response.status);
    const body = await response.json() as any;
    if (typeof body.model !== 'string' || (isPinnedModel(model) && body.model !== model)) throw new Error('Jev model version mismatch');
    if (!body.answers || Object.keys(body.answers).length !== Object.keys(questions).length) throw new Error('Incomplete Jev response');
    const answers: Record<string,Answer> = {};
    for (const [id,q] of Object.entries(questions)) answers[id] = validateAnswer(q,body.answers[id]);
    if (!Number.isSafeInteger(body.usage?.input_tokens) || body.usage.input_tokens < 0) throw new Error('Invalid Jev usage');
    return { model:body.model, answers, inputTokens:body.usage.input_tokens, ms:Math.round(performance.now()-start) };
  } };
}
