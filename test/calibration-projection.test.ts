import {describe,it,expect} from 'vitest';
import {projectThreshold,QUALIFICATION_TARGET_PER_OUTCOME} from '../src/adjudication/qualification.js';

/** The counts are the real calibration scores of the run refused on 2026-09-27
 * (development 600, conditions), split evenly between the two binding outcomes
 * as the pilot showed: threshold -> accepted/errors. */
const outcomes=['satisfied','unsatisfied'] as const;
const even=(accepted:number,errors:number)=>({
 satisfied:{accepted:Math.ceil(accepted/2),errors:Math.ceil(errors/2)},
 unsatisfied:{accepted:Math.floor(accepted/2),errors:Math.floor(errors/2)}});
const scores:{threshold:number;accepted:number;errors:number}[]=[
 {threshold:.5,accepted:496,errors:25},{threshold:.6,accepted:484,errors:20},
 {threshold:.7,accepted:469,errors:14},{threshold:.8,accepted:432,errors:4},
 {threshold:.85,accepted:393,errors:1},{threshold:.9,accepted:350,errors:0},
 {threshold:.95,accepted:250,errors:0},{threshold:.98,accepted:149,errors:0}];
const project=(s:{threshold:number;accepted:number;errors:number})=>
 projectThreshold(s.threshold,even(s.accepted,s.errors),outcomes,600);

describe('calibration projects the standard the holdout enforces',()=>{
 it('refuses a threshold whose point rate passes but whose bound cannot certify',()=>{
  const eight=project(scores.find(s=>s.threshold===.8)!);
  expect(eight.admissible).toBe(false);
  expect(eight.reason).toContain('Projected error bound');
  // Four errors in 432 accepted is 0.93%: inside one per cent as a point
  // estimate, which is why the rate rule selected it, and outside it as a bound.
  for(const p of eight.projected)expect(p.errors).toBeGreaterThan(0);
 });
 it('refuses one development error once it projects beyond the sample it buys',()=>{
  // The target is what decides this. Eight hundred accepted certifies two errors
  // in the rarer outcome (0.96%) and three at 1.17%: one development error in the
  // development sample of one hundred and ninety-seven scales to four in eight
  // hundred and four, which is 1.37%, so it is refused. A sample that measured
  // clean at the same threshold is what the extra cases are bought to certify.
  const eightFive=project(scores.find(s=>s.threshold===.85)!);
  expect(eightFive.admissible).toBe(false);
  for(const p of eightFive.projected)expect(p.n).toBeGreaterThanOrEqual(QUALIFICATION_TARGET_PER_OUTCOME-1);
  expect(eightFive.projected.reduce((sum,p)=>sum+p.errors,0)).toBeGreaterThan(0);
  expect(eightFive.projected.some(p=>p.upper>=.01)).toBe(true);
 });
 it('admits the zero-error thresholds and prefers the widest coverage',()=>{
  const admissible=scores.map(project).filter(p=>p.admissible);
  expect(admissible.map(p=>p.threshold)).toEqual([.9,.95,.98]);
  const selected=[...admissible].sort((a,b)=>
   scores.find(s=>s.threshold===b.threshold)!.accepted-scores.find(s=>s.threshold===a.threshold)!.accepted||b.threshold-a.threshold)[0];
  expect(selected.threshold).toBe(.9);
 });
 it('refuses a threshold that binds no outcome or cannot size a holdout',()=>{
  expect(projectThreshold(.9,{satisfied:{accepted:10,errors:0},unsatisfied:{accepted:0,errors:0}},outcomes,600))
   .toMatchObject({admissible:false,reason:'No binding coverage for every outcome'});
  expect(projectThreshold(.9,{satisfied:{accepted:0,errors:0},unsatisfied:{accepted:0,errors:0}},outcomes,600).admissible).toBe(false);
 });
 it('never projects a zero-error threshold into any error',()=>{
  for(const threshold of [.9,.95,.98]){
   const projected=project(scores.find(s=>s.threshold===threshold)!);
   expect(projected.projected.every(p=>p.errors===0&&p.upper<.01)).toBe(true);
  }
 });
});
