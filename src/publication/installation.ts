import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestOf } from './permit.js';

/** Pin the installed verifier and its compiled proof artifact, not a mutable alias.
 * The service account/host must protect this installation and the policy file. */
export function installationDigest(leanDirectory:string):string {
  const here=path.dirname(fileURLToPath(import.meta.url));
  const sourceMode=import.meta.url.endsWith('.ts');
  const files=['authority','permit','kernel','installation','receive','state','cli','publish','gitTransport','githubApp','publisherService','receipts','courtAdapter','adjudicate','isolatedChecks','checkerInstallation','exactArchive','checkClient','checkWorker','governanceWorker','governancePreservation','historicalAuthority','opinionCustody','mediaCustody','projectionDocuments','projectionCourt','projectionRuntime','projectionIdentity','projectionArchive','projectionPresentation','../lock','../paths','../court/store','../court/transaction','../kernel/book','../kernel/bridge','../kernel/enact','../lean/runner','../adjudication/coordinator','../adjudication/traceContext','../adjudication/types','../llm/json','../llm/provider','../llm/claudeCli','../llm/modelIdentity','../llm/anthropicApi'].map(n=>[n,fs.readFileSync(path.join(here,n+(sourceMode?'.ts':'.js'))).toString('base64')]);
  for(const f of ['Vjs/Publication.lean','.lake/build/lib/lean/Vjs/Publication.olean','lakefile.toml','lake-manifest.json','lean-toolchain'])
    files.push([f,fs.readFileSync(path.join(leanDirectory,f)).toString('base64')]);
  return digestOf({files,node:process.versions.node});
}
