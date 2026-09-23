#!/bin/sh
# Administrator-only installation of an independently reviewed archive. Never run
# this on an arbitrary candidate or expose this entry point to candidate jobs.
set -eu
[ "$(id -u)" = 0 ] || { echo 'Host administration is required' >&2; exit 1; }
[ "$#" = 3 ] || { echo 'Usage: install-reviewed-release.sh ARCHIVE SHA256 COMMIT' >&2; exit 1; }
archive=$1
checksum=$2
revision=$3
case "$checksum" in *[!0-9a-f]*|'') exit 1;; esac
case "$revision" in *[!0-9a-f]*|'') exit 1;; esac
[ "${#checksum}" = 64 ] && [ "${#revision}" = 40 ]
printf '%s  %s\n' "$checksum" "$archive" | sha256sum --check --status
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
python3 "$script_dir/check-release-archive.py" "$archive"
release="/opt/vjs-publication/releases/$revision"
[ ! -e "$release" ] || { echo 'Release already exists; refusing replacement' >&2; exit 1; }
stage=$(mktemp -d /opt/vjs-publication/releases/.build-XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT HUP INT TERM
tar -xf "$archive" -C "$stage" --no-same-owner --no-same-permissions
chown -hR vjs-checker:vjs-checker "$stage"
chmod 0755 "$stage"
# No credentials are installed. Only the fixed reviewed release is executed here.
# Candidate evaluation needs a separate sandbox and must never use this account.
runuser -u vjs-checker -- env -i HOME=/var/lib/vjs-publication/checker \
  PATH=/opt/vjs-publication/toolchains/lean-4.33.1-linux/bin:/usr/local/bin:/usr/bin:/bin \
  VJS_REQUIRE_PUBLICATION_TESTS=1 sh -eu -c '
    cd "$1"
    npm ci --ignore-scripts --no-audit --no-fund
    npm run build
    (cd lean && lake build && lake env leanchecker Vjs)
    npm test
  ' sh "$stage"
printf '%s\n' "$revision" > "$stage/RELEASE_COMMIT"
printf '%s\n' "$checksum" > "$stage/RELEASE_ARCHIVE_SHA256"
chown -hR root:root "$stage"
chmod -R a-w "$stage"
mv "$stage" "$release"
trap - EXIT HUP INT TERM
# Lake consults the dependency's Git remote even for `lake env`. Register only
# this immutable, root-owned dependency so service users can inspect it. Never
# use a wildcard or register a candidate checkout as safe.
git config --system --add safe.directory "$release/lean/.lake/packages/vps"
printf 'Installed reviewed release %s; no service or bypass enabled.\n' "$revision"
