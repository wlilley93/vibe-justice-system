import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {seed,CONTRACTS} from '../src/adjudication/procedures.js';
import {hash,type DecisionTrace,type Procedure} from '../src/adjudication/types.js';
import {replayPilot,selectStepUp} from '../src/adjudication/pilotReplay.js';

const outcomes=CONTRACTS.conditions.outcomes as readonly string[];
const procedure:Procedure={...seed('conditions'),threshold:.8};
const answer=(choice:string,probability:number)=>{
 const rest=(1-probability)/2;
 return {type:'choice' as const,choice,confidence:probability,
  probabilities:{yes:choice==='yes'?probability:rest,no:choice==='no'?probability:rest,unknown:rest}};
};
const trace=(outcome:string,fit:number):DecisionTrace=>({
 outcome:'@decide:'+outcome,procedureHash:hash(procedure),path:['fit','match','result'],
 entries:[{node:'fit',answer:answer('yes',fit),ms:5},{node:'match',answer:answer('yes',.99),ms:5},
  {node:'result',answer:answer(outcome===outcomes[0]?'yes':'no',.99),ms:5}],
} as unknown as DecisionTrace);

/** A pilot's own evidence: two decisions that bind at any threshold and one that
 * only binds below 0.9 - the routing error conditions and completion both hit. */
const cases=[
 {baseId:'case-satisfied',expected:'satisfied',actual:'satisfied',fit:.99},
 {baseId:'case-unsatisfied',expected:'unsatisfied',actual:'unsatisfied',fit:.99},
 {baseId:'case-marginal',expected:'refer',actual:'unsatisfied',fit:.88},
];
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-pilot-replay-'));
for(const c of cases){
 const dir=path.join(directory,'cases',hash(c.baseId));
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'checkpoint.json'),
  JSON.stringify({results:{'jev-decision':{actual:c.actual,model:'jev-1.13.0',reason:'fixture',trace:trace(c.actual,c.fit)}}}));
}
const subject=cases.map(c=>({baseId:c.baseId,expected:c.expected}));

describe('replaying a pilot at other thresholds',()=>{
 it('re-derives outcomes from the recorded answers without sampling again',()=>{
  const {read,unreadable,replays}=replayPilot(directory,subject,procedure,[.8,.9]);
  expect({read,unreadable}).toEqual({read:3,unreadable:0});
  const [low,high]=replays;
  expect(low.counts.satisfied).toEqual({accepted:1,errors:0});
  expect(low.counts.unsatisfied).toEqual({accepted:2,errors:1});
  expect(high.counts.unsatisfied).toEqual({accepted:1,errors:0});
  expect(high.counts.satisfied).toEqual({accepted:1,errors:0});
  expect(high.coverage).toBeCloseTo(2/3,3);
 });
 it('raises the threshold only when the pilot supports it and the projection admits it',()=>{
  const {replays}=replayPilot(directory,subject,procedure,[.8,.9]);
  expect(selectStepUp(replays,[.8,.9],.8,outcomes,3)).toBe(.9);
  expect(selectStepUp(replays,[.8],.8,outcomes,3)).toBeNull();
  expect(selectStepUp(replays,[.8,.9],.9,outcomes,3)).toBeNull();
 });
 it('counts an unreadable checkpoint rather than scoring it',()=>{
  const {read,unreadable}=replayPilot(directory,[...subject,{baseId:'missing',expected:'satisfied'}],procedure,[.9]);
  expect(read).toBe(3);expect(unreadable).toBe(1);
 });
});
