import fs from 'node:fs';
import {z} from 'zod';
import {atomicJson} from '../court/transaction.js';

const Step=z.enum(['traditional-prepare','traditional-opinion','traditional-filing','jev-prepare','jev-decision','jev-opinion','jev-filing']);
type StepName=z.infer<typeof Step>;
const Leg=z.enum(['traditional','jev']);
type LegName=z.infer<typeof Leg>;
const JournalSchema=z.object({
 version:z.literal(1),pin:z.string().regex(/^[a-f0-9]{64}$/),
 results:z.record(Step,z.unknown()),
 charges:z.array(z.object({step:Step,leg:Leg,ms:z.number().finite().nonnegative()}).strict()),
 active:z.object({step:Step,leg:Leg,startedAt:z.number().finite()}).strict().optional(),
 failures:z.array(z.object({step:Step,kind:z.enum(['interrupted','timeout','provider-output','model-identity','verification','unavailable'])}).strict()),
}).strict();

/** Each model result is durable before filing begins. A resumed step retains its
 * original elapsed time; failures add cost rather than disappearing from P95.
 * An interrupted Jev decision is permanently referred, never sampled again. */
export class EvaluationJournal {
 private state:z.infer<typeof JournalSchema>;
 constructor(private file:string,pin:string,private now:()=>number=()=>Date.now()){
  this.state=fs.existsSync(file)?JournalSchema.parse(JSON.parse(fs.readFileSync(file,'utf8'))):
   JournalSchema.parse({version:1,pin,results:{},charges:[],failures:[]});
  if(this.state.pin!==pin)throw new Error('Evaluation checkpoint binding changed');
  if(this.state.active){
   const active=this.state.active,ms=this.now()-active.startedAt;
   if(ms<0)throw new Error('Evaluation recovery clock moved backwards');
   this.state.charges.push({step:active.step,leg:active.leg,ms});
   this.state.failures.push({step:active.step,kind:'interrupted'});
   delete this.state.active;
  }
  this.save();
 }
 private save(){atomicJson(this.file,JournalSchema.parse(this.state));}
 elapsed(leg:LegName){return this.state.charges.filter(c=>c.leg===leg).reduce((n,c)=>n+c.ms,0);}
 interruptedDecision(){return this.state.failures.some(f=>f.step==='jev-decision')&&!Object.hasOwn(this.state.results,'jev-decision');}
 async step<T>(step:StepName,leg:LegName,run:()=>Promise<T>,parse:(input:unknown)=>T):Promise<T>{
  if(!step.startsWith(leg+'-'))throw new Error('Evaluation step belongs to another leg');
  if(Object.hasOwn(this.state.results,step))return parse(this.state.results[step]);
  if(this.state.active)throw new Error('Concurrent evaluation checkpoint step');
  const startedAt=this.now();
  this.state.active={step,leg,startedAt};this.save();
  try{
   const result=parse(await run());
   this.state.results[step]=result;
   return result;
  }catch(error){
   const e=error as {timedOut?:boolean;code?:unknown;message?:unknown};
   const message=typeof e?.message==='string'?e.message:'';
   const kind=e?.timedOut?'timeout':/baseline.*(model|identity)|model.*drift/i.test(message)?'model-identity':
    e?.code===5?'provider-output':/lean|kernel|filing|proof/i.test(message)?'verification':'unavailable';
   this.state.failures.push({step,kind});throw error;
  }finally{
   this.state.charges.push({step,leg,ms:Math.max(0,this.now()-startedAt)});
   delete this.state.active;this.save();
  }
 }
}
