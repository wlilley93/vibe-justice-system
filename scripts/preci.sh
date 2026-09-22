#!/usr/bin/env bash
# VJS V3 local verification. Live model qualification is a separate workflow.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
npm run build
npm test
(cd lean && lake build && lake env leanchecker Vjs)
node dist/cli.js gate --staged
