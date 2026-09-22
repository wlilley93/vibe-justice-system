#!/bin/sh
# Administrator-only; builds no candidate code and provisions no credentials.
set -eu
[ "$(id -u)" = 0 ] || exit 1
source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT HUP INT TERM
cp /usr/local/bin/node "$stage/node"
cp "$source_dir/sandbox.Dockerfile" "$stage/Dockerfile"
cp "$source_dir/sandbox-entry.sh" "$stage/sandbox-entry.sh"
docker build --quiet --tag vjs-verification:local "$stage"
