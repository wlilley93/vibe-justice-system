import {describe,it,expect} from 'vitest';
import {assessSpeed} from '../src/adjudication/qualification.js';

/** assessSpeed takes plain measurements, so edge cases the paired runner cannot
 * produce - a zero bench time, an empty sample - are stated exactly here. These
 * guards lost their coverage when the pilot screen began reading reasons. */
const row=(over:Partial<{actual:string;jevTotalMs:number;traditionalTotalMs:number}>={})=>
 ({actual:'satisfied',jevTotalMs:20,traditionalTotalMs:100,...over});

describe('the speed standard refuses measurements it cannot take',()=>{
 it('refuses a fast path whose bench time is zero',()=>{
  const r=assessSpeed([row({traditionalTotalMs:0}),row({traditionalTotalMs:0})],['satisfied']);
  expect(r.reasons).toContain('Fast-path P95 improvement below 20%');
  expect(r.fastRatio).toBe(Infinity);
 });
 it('refuses an empty sample on all three questions',()=>{
  // With no rows there is no bench median to measure against either, so the
  // referral question refuses too rather than reading as a clean zero.
  const r=assessSpeed([],['satisfied']);
  expect(r.reasons).toEqual(['Fast-path P95 improvement below 20%','Typical packet not 20% faster than the bench','Referral overhead above a quarter of the bench time']);
 });
 it('charges no referral overhead when nothing is referred',()=>{
  const r=assessSpeed([row(),row({actual:'satisfied'})],['satisfied']);
  expect(r.reasons).toEqual([]);
  expect(r.fallbackOverheadMs).toBe(0);
 });
 it('publishes the mixture P95 ratio without gating on it',()=>{
  // Eighteen resolved packets at 20ms against a 100ms bench and two referrals
  // costing 110ms against the same bench: the P95 mixture ratio is 1.10, which
  // the superseded gate refused at 1.05. The typical packet is still five times
  // faster and each referral costs a tenth of a bench run, so nothing fires.
  const rows=[...Array.from({length:18},()=>row()),row({actual:'refer',jevTotalMs:110}),row({actual:'refer',jevTotalMs:110})];
  const r=assessSpeed(rows,['satisfied']);
  expect(r.totalRatio).toBeCloseTo(1.1,2);
  expect(r.mixtureRatio).toBeLessThanOrEqual(.8);
  expect(r.reasons).toEqual([]);
 });
});
