import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect} from 'vitest';
import {splitReportFor,fixtureRuntime} from './helpers/splitQualification.js';
import {seed} from '../src/adjudication/procedures.js';
import {hash,DEFAULT_POLICY} from '../src/adjudication/types.js';
import {assessSplitQualification,qualificationEvidenceHash} from '../src/adjudication/splitQualification.js';
fixtureJurisdiction();
const p=seed('completion');
it('requires complete, independent pilot-backed evidence before qualification',()=>{
 const report=splitReportFor(p),result=assessSplitQualification(report,p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime);
 expect(result.qualified).toBe(true);expect(result.perOutcome.every(o=>o.n>=299&&o.errors===0&&o.upper<.01)).toBe(true);
});
it.each(['pilot omitted','pilot digest','pilot reuse','sample sizing','scope','freeze','baseline','runtime','error','filing'])(
 'rejects changed qualification evidence: %s',change=>{
 const r=splitReportFor(p);
 if(change==='pilot omitted')delete r.evaluation.plan.pilotEvidence;
 if(change==='pilot digest')r.evaluation.plan.latency.pilotDigest=hash('changed');
 if(change==='pilot reuse')r.evaluation.plan.excludedBases.pop();
 if(change==='sample sizing')r.evaluation.plan.latency.count++;
 if(change==='scope')r.scope=hash('changed');
 if(change==='freeze')r.evaluation.plan.frozenAt='2026-01-01T12:00:00.000Z';
 if(change==='baseline')r.evaluation.plan.baseline.requestedModel='changed';
 if(change==='runtime')r.evaluation.plan.runtime=hash('changed');
 if(change==='error')r.evaluation.accuracy.rows.filter(x=>x.split==='holdout').slice(0,50).forEach(x=>x.actual=x.expected==='supported'?'contradicted':'supported');
 if(change==='filing')r.evaluation.latency.rows[0].verifiedFiling=false;
 let qualified=false;try{qualified=assessSplitQualification(r,p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime).qualified;}catch{}
 expect(qualified).toBe(false);
});

it('charges serving evidence verification to total Jev resolution time',()=>{
 const r=splitReportFor(p);r.verification.forEach(v=>v.ms=90);
 const result=assessSplitQualification(r,p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime);
 expect(result.qualified).toBe(false);expect(result.jevP95).toBe(110);
 expect(result.reasons).toContain('Fast-path P95 including serving verification improvement below 20%');
 expect(result.reasons).toContain('Typical packet including serving verification not 20% faster than the bench');
 r.verification.pop();expect(assessSplitQualification(r,p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime).qualified).toBe(false);
});

/** Move a share of the paired rows from the fast path to the fallback, dearer
 * than the bench they fall back to, and rebind the serving verification. */
const referRows=(r:ReturnType<typeof splitReportFor>,count:number,ms:number)=>{
 for(const row of r.evaluation.latency.rows.slice(0,count)){
  const accuracy=r.evaluation.accuracy.rows.find(x=>x.baseId===row.baseId)!;
  accuracy.actual='refer';row.actual='refer';row.jevTotalMs=ms;
 }
 r.verification.forEach(v=>{v.evidenceHash=qualificationEvidenceHash(r);});
 return assessSplitQualification(r,p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime);
};
it('refuses a referral dearer than the bench it falls back to',()=>{
 // The mandatory sentinels already occupy part of the fallback set, so the dear
 // referrals have to be a majority of it before the median moves. The typical
 // packet stays fast: only the referral question can carry this.
 const regressed=referRows(splitReportFor(p),20,240);
 expect(regressed.reasons).toContain('Referral overhead above a quarter of the bench time');
 expect(regressed.reasons).not.toContain('Fast-path P95 improvement below 20%');
 expect(regressed.reasons).not.toContain('Typical packet not 20% faster than the bench');
 expect(regressed.fastRatio).toBeLessThan(.8);
 expect(regressed.abstentionRate).toBeGreaterThan(0);
});
it('refuses a deployment whose typical packet is no faster than the bench',()=>{
 // A majority falls back at a small overhead each: the referral median stays
 // inside its bound and only the typical packet moves.
 const regressed=referRows(splitReportFor(p),40,120);
 expect(regressed.reasons).toContain('Typical packet not 20% faster than the bench');
 expect(regressed.reasons).not.toContain('Referral overhead above a quarter of the bench time');
 expect(regressed.reasons).not.toContain('Fast-path P95 improvement below 20%');
 expect(regressed.mixtureRatio).toBeGreaterThan(.8);
});
it('certifies a deployment that is fast where it decides and cheap where it refers',()=>{
 const clean=assessSplitQualification(splitReportFor(p),p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime);
 expect(clean.qualified).toBe(true);
 expect(clean.reasons).toEqual([]);
 expect(clean.mixtureRatio).toBeLessThanOrEqual(.8);
 expect(clean.totalRatio).toBeLessThanOrEqual(1.05);
});
