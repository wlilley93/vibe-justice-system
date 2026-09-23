import {afterAll} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {root,setRoot} from '../../src/paths.js';

/** Install before module-level binding fixtures are constructed. Pure evidence
 * tests must not read a developer's provider, credentials or instruction pins. */
export function fixtureJurisdiction(){
 const prior=root(),directory=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-evidence-fixture-'));
 fs.writeFileSync(path.join(directory,'vjs.config.json'),JSON.stringify({provider:'cli',model:'fixture-baseline-1'}));
 setRoot(directory);
 afterAll(()=>{setRoot(prior);fs.rmSync(directory,{recursive:true,force:true});});
}
