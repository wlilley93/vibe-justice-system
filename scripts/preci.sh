#!/usr/bin/env bash
# VJS V3 local verification. Live model qualification is a separate workflow.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
npm run build
(cd lean && lake build && lake env leanchecker Vjs)
VJS_REQUIRE_PUBLICATION_TESTS=1 npm test
node dist/cli.js gate --staged
