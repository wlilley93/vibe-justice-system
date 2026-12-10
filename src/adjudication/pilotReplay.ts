import fs from 'node:fs';
import path from 'node:path';
import {hash,type DecisionTrace,type Procedure} from './types.js';
import {CONTRACTS} from './procedures.js';
import {outcomeAtThreshold} from './development.js';
import {projectThreshold,type OutcomeCounts} from './qualification.js';

/** Replay a pilot's recorded Jev decisions at other thresholds. The answers are
 * already on disk, so a threshold the pilot's own evidence supports costs nothing
 * to discover - and a development sample of a few hundred cases cannot see a rate
 * of a few tenths of one per cent, which is the rate that decides whether a
 * holdout can certify. Nothing here samples a model again. */
export type ThresholdReplay={threshold:number;counts:OutcomeCounts;accepted:number;coverage:number};

export function replayPilot(directory:string,cases:readonly {baseId:string;expected:string}[],p:Procedure,thresholds:readonly number[]):{read:number;unreadable:number;replays:ThresholdReplay[]}{
 const outcomes=CONTRACTS[p.family].outcomes as readonly string[];
 const counts=thresholds.map(()=>Object.fromEntries(outcomes.map(outcome=>[outcome,{accepted:0,errors:0}])) as OutcomeCounts);
 let read=0,unreadable=0;
 for(const c of cases){
  let decision:{actual:string;trace?:DecisionTrace}|undefined;
  try{decision=JSON.parse(fs.readFileSync(path.join(directory,'cases',hash(c.baseId),'checkpoint.json'),'utf8'))?.results?.['jev-decision'];}
  catch{unreadable++;continue;}
  if(!decision||typeof decision.actual!=='string'){unreadable++;continue;}
  read++;
  thresholds.forEach((threshold,index)=>{
   let actual:string;
   // A case the procedure cannot bind at this threshold is counted as referred by
   // outcomeAtThreshold itself; a thrown binding error means the checkpoint does
   // not belong to this procedure, and such a case is skipped rather than scored.
   try{actual=outcomeAtThreshold(decision!,p,threshold);}catch{return;}
   if(!outcomes.includes(actual))return;
   const cell=counts[index][actual];cell.accepted++;
   if(actual!==c.expected)cell.errors++;
  });
 }
 return {read,unreadable,replays:thresholds.map((threshold,index)=>{
  const accepted=Object.values(counts[index]).reduce((total,cell)=>total+cell.accepted,0);
  return {threshold,counts:counts[index],accepted,coverage:read?accepted/read:0};
 })};
}

/** Raise the threshold when the pilot's own replay says the current one cannot
 * pass the screens the holdout would enforce. Two failures are statements about
 * the threshold rather than the procedure - a per-outcome rate above the one per
 * cent the pilot screens on, and a projected bound the holdout could not certify -
 * and a higher threshold is the answer to both. Speed failures are not: a higher
 * threshold refers more packets, so those reject instead of stepping up.
 *
 * The rule mirrors the calibration's: among thresholds the development projection
 * already admits, take the one the pilot accepted the most decisions at - never a
 * lower threshold, and never one below the coverage the standard requires. */
export function selectStepUp(replays:readonly ThresholdReplay[],admissible:readonly number[],current:number,outcomes:readonly string[],eligible:number):number|null{
 const accepts=(replay:ThresholdReplay)=>Object.values(replay.counts).reduce((total,cell)=>total+cell.accepted,0);
 // One check, not two: the projection scales each outcome's errors to the sample
 // the pilot would size, so a rate the screen would refuse on already fails the
 // projected bound. Carrying the rate check here as well would be a second copy of
 // the same rule, which is how a standard and its gates drift apart.
 const passes=(replay:ThresholdReplay)=>projectThreshold(replay.threshold,replay.counts,outcomes,eligible).admissible;
 const currentReplay=replays.find(replay=>replay.threshold===current);
 if(currentReplay&&passes(currentReplay))return null;
 const candidates=replays
  .filter(replay=>replay.threshold>current&&admissible.includes(replay.threshold)&&replay.coverage>=.3)
  .filter(passes)
  .sort((a,b)=>accepts(b)-accepts(a)||b.threshold-a.threshold);
 return candidates.length?candidates[0].threshold:null;
}
