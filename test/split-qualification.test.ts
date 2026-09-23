import {fixtureJurisdiction} from './helpers/jurisdiction.js';
import {it,expect} from 'vitest';
import {splitReportFor,fixtureRuntime} from './helpers/splitQualification.js';
import {seed} from '../src/adjudication/procedures.js';
import {hash,DEFAULT_POLICY} from '../src/adjudication/types.js';
import {assessSplitQualification} from '../src/adjudication/splitQualification.js';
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
 expect(result.reasons).toContain('Total P95 including serving verification improvement below 20%');
 r.verification.pop();expect(assessSplitQualification(r,p,DEFAULT_POLICY,'jev-1.13.0',fixtureRuntime).qualified).toBe(false);
});
