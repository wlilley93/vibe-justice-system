// Candidate CI is a diagnostic, not an independent publication authorization.
import {execFileSync} from 'node:child_process';
import {parseNameStatusZ,evaluateGate} from '../dist/kernel/gate.js';
const base=process.env.VJS_CHANGE_BASE;
if(!base||! /^[a-f0-9]{40}$/.test(base)||/^0+$/.test(base))throw new Error('An exact existing base commit is required; no HEAD~1 fallback');
execFileSync('git',['cat-file','-e',base+'^{commit}']);
const diff=execFileSync('git',['diff','--name-status','-z',base,'HEAD'],{encoding:'utf8'});
const result=await evaluateGate(parseNameStatusZ(diff));
console.log(JSON.stringify(result));
if(!result.allow)process.exitCode=6;
