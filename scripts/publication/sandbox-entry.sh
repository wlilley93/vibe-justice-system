#!/bin/bash
# Installed in the pinned image, never loaded from candidate code.
set -euo pipefail
check=${1:?Missing fixed check name}
case "$check" in typescript|tests|lean|proofs|governance|boundary|enforcement) ;; *) exit 1;; esac
mkdir /tmp/work
tar -xf /input/candidate.tar -C /tmp/work --no-same-owner --no-same-permissions
cd /tmp/work
# Only trusted installed code reads private evidence; never compile candidate code here.
if [ "$check" = governance ]; then
  node /opt/trusted/dist/publication/governanceWorker.js /tmp/work /input/preservation.json "${VJS_PRESERVATION_DIGEST:?Missing protected evidence pin}"
fi
# A new dependency/kernel configuration requires a reviewed runtime image/release.
for file in package.json package-lock.json lean/lakefile.toml lean/lake-manifest.json lean/lean-toolchain; do
  cmp "$file" "/opt/trusted/$file" >/dev/null
done
rm -rf node_modules lean/.lake
ln -s /opt/trusted/node_modules node_modules
mkdir -p lean/.lake
ln -s /opt/trusted/lean/.lake/packages lean/.lake/packages
cp -R /opt/trusted/lean/.lake/build lean/.lake/build
chmod -R u+w lean/.lake/build
git config --global --add safe.directory /opt/trusted/lean/.lake/packages/vps
export GIT_CONFIG_NOSYSTEM=1
export VJS_REQUIRE_PUBLICATION_TESTS=1
# Use the reviewed compilation profile and regression suite. Candidate scripts,
# test files, Vite configs and package lifecycle hooks never select the checks.
cp /opt/trusted/tsconfig.json /tmp/work/tsconfig.json
compile() { node /opt/trusted/node_modules/typescript/bin/tsc --project /tmp/work/tsconfig.json; }
regressions() {
  rm -rf test
  cp -R /opt/trusted/test test
  chmod -R u+w test
  printf '%s\n' 'export default {cacheDir:"/tmp/vite-cache",test:{cache:false,include:["test/**/*.test.ts"],maxWorkers:2,minWorkers:1}};' > /tmp/trusted-vitest.config.mjs
  node /opt/trusted/node_modules/vitest/vitest.mjs run --config /tmp/trusted-vitest.config.mjs "$@"
}
case "$check" in
  typescript) compile ;;
  tests) compile; regressions ;;
  lean) (cd lean && lake build Vjs) ;;
  proofs) (cd lean && lake build Vjs && lake env leanchecker Vjs) ;;
  enforcement) compile; regressions test/publication.test.ts test/publication-court.test.ts test/lock.test.ts ;;
  boundary)
    # This phase alone can read the private hashed register; no candidate program runs.
    rm -rf scripts/lib scripts/boundary-scan.sh .git
    mkdir -p scripts/lib
    cp /opt/trusted/scripts/boundary-scan.sh scripts/boundary-scan.sh
    cp /opt/trusted/scripts/lib/denylist.py scripts/lib/denylist.py
    git init -q
    git -c core.hooksPath=/dev/null add --all --force -- . ':!node_modules' ':!lean/.lake'
    VJS_DENYLIST=/input/denylist bash scripts/boundary-scan.sh
    ;;
  governance)
    # Until every migration requirement is resolved, no complete receipt is possible.
    node --input-type=module - <<'JS'
import fs from 'node:fs';
const inventory=JSON.parse(fs.readFileSync('/opt/trusted/publication/migration-inventory.json','utf8'));
if(inventory.version!==1 || !Array.isArray(inventory.requirements) || inventory.requirements.length!==10 || new Set(inventory.requirements.map(r=>r.id)).size!==10 || inventory.requirements.some(r=>!['implemented-tested','verified'].includes(r.status))) {
  console.error('Governance clearance unavailable: protected migration requirements remain unresolved');
  process.exit(1);
}
throw new Error('Substantive governance evaluator has not been commissioned');
JS
    ;;
esac
