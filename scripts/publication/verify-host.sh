#!/bin/sh
# Commissioning checks; this does not issue a receipt or authorize publication.
set -eu
[ "$(id -u)" = 0 ] || exit 1
cd /
[ "$#" = 1 ] || exit 1
revision=$1
case "$revision" in *[!0-9a-f]*|'') exit 1;; esac
[ "${#revision}" = 40 ]
release="/opt/vjs-publication/releases/$revision"
[ -d "$release" ]
for role in court checker issuer publisher; do
  user="vjs-$role"
  [ "$(id -nG "$user")" = "$user" ]
  runuser -u "$user" -- test ! -w /var/run/docker.sock
  runuser -u "$user" -- test ! -w /usr/local/bin/node
  for parent in /opt /opt/vjs-publication /opt/vjs-publication/releases /opt/vjs-publication/toolchains; do
    runuser -u "$user" -- test ! -w "$parent"
  done
  writable=$(runuser -u "$user" -- find "$release" /opt/vjs-publication/toolchains/lean-4.33.1-linux -writable -print -quit)
  [ -z "$writable" ] || { echo 'Service can modify trusted installation' >&2; exit 1; }
  for other in court checker issuer publisher; do
    [ "$role" = "$other" ] && continue
    runuser -u "$user" -- test ! -x "/var/lib/vjs-publication/$other"
  done
done
# Exercise the installed bridge and compiled proof after making everything read-only.
runuser -u vjs-publisher -- env -i HOME=/var/lib/vjs-publication/publisher \
  PATH=/opt/vjs-publication/toolchains/lean-4.33.1-linux/bin:/usr/local/bin:/usr/bin:/bin \
  node --input-type=module - "$release" <<'JS'
import {pathToFileURL} from 'node:url';
const release=process.argv[2];
const {admit}=await import(pathToFileURL(release+'/dist/publication/kernel.js'));
const {installationDigest}=await import(pathToFileURL(release+'/dist/publication/installation.js'));
const leanDirectory=release+'/lean';
const update={repository:'fixture/repo',refName:'refs/heads/canon',base:'a'.repeat(40),head:'b'.repeat(40),tree:'c'.repeat(40),policy:'d'.repeat(64),verifier:installationDigest(leanDirectory)};
const verdict=await admit(update,null,{leanDirectory,maxLifetime:900},{fresh:true,fastForward:true,now:1});
if(verdict.allow || !verdict.reason.includes('missingPermit')) throw new Error('Installed Lean admission smoke test failed');
console.log(JSON.stringify({isolation:'passed',missingPermit:'denied by Lean',verifier:update.verifier,publicationAuthorized:false}));
JS
