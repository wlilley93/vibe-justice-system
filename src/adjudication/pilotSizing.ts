import {hash} from './types.js';
import {percentile95} from './qualification.js';

export const PILOT_COUNT=384;
/** Empirical planning heuristic, not a confidence guarantee. Resample paired
 * pilot rows and choose a frozen size before observing any holdout result.
 * Bootstrap cannot reveal tails absent from the pilot; activation must still
 * require actual full-path measurements and deployment applicability.
 *
 * The schedule extends to a thousand and twenty-four because the bar has to be
 * reachable by paying for it. The completion pilot of 2026-09-28 passed every
 * measured screen - no errors in either outcome, coverage 0.71, fast path 0.41 -
 * and was refused at a relative width of 0.201 against 0.200, with conditions
 * having passed the same bar at 0.199. A difference of one part in two hundred
 * is inside the bootstrap's own resampling noise, and the honest answers are to
 * measure more or to say the tail cannot be planned; redefining the bar is
 * neither. Doubling the sample brings that pilot's width to about 0.14, and the
 * cost is timed cases the holdout was going to run anyway. */
export function sizeLatencySample(input:readonly {jevTotalMs:number;traditionalTotalMs:number}[]){
 if(input.length<PILOT_COUNT||input.some(r=>!Number.isFinite(r.jevTotalMs)||r.jevTotalMs<=0||!Number.isFinite(r.traditionalTotalMs)||r.traditionalTotalMs<=0))
  throw new Error('Timing pilot requires at least 64 positive paired measurements');
 const rows=input.map(r=>({jevTotalMs:r.jevTotalMs,traditionalTotalMs:r.traditionalTotalMs}));
 const pilotDigest=hash(rows),seed=hash({method:'paired-p95-planning-v1',pilotDigest});
 let counter=0,words:number[]=[];
 const draw=()=>{for(;;){
  if(!words.length){const h=hash({seed,counter:counter++});words=Array.from({length:8},(_,i)=>parseInt(h.slice(i*8,i*8+8),16));}
  const x=words.pop()!,limit=Math.floor(2**32/rows.length)*rows.length;
  if(x<limit)return rows[x%rows.length];
 }};
 const reference=[percentile95(rows.map(r=>r.jevTotalMs)),percentile95(rows.map(r=>r.traditionalTotalMs))];
 const trials:{count:number;relativeWidths:number[]}[]=[];
 for(const count of [64,128,256,512,1024]){
  const quantiles:[number[],number[]]=[[],[]];
  for(let b=0;b<500;b++){
   const sample=Array.from({length:count},draw);
   quantiles[0].push(percentile95(sample.map(r=>r.jevTotalMs)));
   quantiles[1].push(percentile95(sample.map(r=>r.traditionalTotalMs)));
  }
  const relativeWidths=quantiles.map((values,i)=>{values.sort((a,b)=>a-b);return (values[474]-values[24])/reference[i];});
  trials.push({count,relativeWidths});
  if(relativeWidths.every(w=>w<=.2))return {method:'paired-p95-planning-v1' as const,pilotDigest,seed,count,adequate:true,trials};
 }
 return {method:'paired-p95-planning-v1' as const,pilotDigest,seed,count:512,adequate:false,trials};
}
