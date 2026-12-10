import fs from 'node:fs';
import {z} from 'zod';
import {R} from '../paths.js';
import {atomicJson} from '../court/transaction.js';
import {CasePacketSchema,QuestionSchema,AnswerSchema,hash} from './types.js';

/** Intake is a fallible routing finding, never a merits ruling. */
export const IntakeRecordSchema=z.object({
  question:QuestionSchema,state:z.object({record:CasePacketSchema,authority:z.unknown()}).strict(),
  answer:AnswerSchema,model:z.string().min(1),ms:z.number().nonnegative(),
}).strict();
export type IntakeRecord=z.infer<typeof IntakeRecordSchema>;
export function saveIntakeRecord(input:IntakeRecord):string {
  const record=IntakeRecordSchema.parse(input),id=hash(record);
  atomicJson(R('.court','intake','records',id+'.json'),record);return id;
}
export function readIntakeRecord(id:string):IntakeRecord {
  if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Invalid intake record reference');
  const record=IntakeRecordSchema.parse(JSON.parse(fs.readFileSync(R('.court','intake','records',id+'.json'),'utf8')));
  if(hash(record)!==id)throw new Error('Intake record changed');
  return record;
}
