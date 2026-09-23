#!/bin/sh
# Administrator-only. Requires an already reviewed read-only release and private
# object mirror. Grants only the fixed check worker, never Docker or a shell.
set -eu
[ "$(id -u)" = 0 ] && [ "$#" = 4 ] || { echo 'Usage (root): install-check-worker.sh REVISION IMAGE PRESERVATION_FILE PRESERVATION_DIGEST' >&2; exit 1; }
revision=$1
image=$2
preservation=$3
preservation_digest=$4
case "$revision" in *[!0-9a-f]*|'') exit 1;; esac
[ "${#revision}" = 40 ]
digest=${image#sha256:}
[ "$image" = "sha256:$digest" ] && [ "${#digest}" = 64 ]
case "$digest" in *[!0-9a-f]*) exit 1;; esac
release="/opt/vjs-publication/releases/$revision"
[ -f "$release/dist/publication/checkWorker.js" ]
[ -d /var/lib/vjs-publication/objects.git ]
[ -s /var/lib/vjs-publication/commissioning-private/register ]
[ "$(id -nG vjs-checker)" = vjs-checker ]
docker image inspect "$image" >/dev/null
install -d -m 0755 /etc/vjs-publication
stage=$(mktemp -d /etc/vjs-publication/.checker-stage-XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT HUP INT TERM
# All validation and snapshots precede any change to the live configuration.
/usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/empty /usr/local/bin/node --input-type=module - "$release" "$revision" "$image" "$preservation" "$preservation_digest" "$stage" <<'JS'
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
const [release,revision,image,source,digest,stage]=process.argv.slice(2);
const load=name=>import(pathToFileURL(release+'/dist/publication/'+name+'.js').href);
const {protectedPath}=await load('publisherService');
protectedPath(release,0,'directory');
protectedPath(release+'/dist/publication/checkWorker.js',0,'file');
protectedPath(source,0,'file',true);
const {stageCheckerSettings}=await load('checkerInstallation');
const prepared=stageCheckerSettings(revision,image,source,digest,stage);
for(const [file,kind,secret] of [
 ['/etc/vjs-publication/preservation','directory',true],
 [prepared.settings.preservation.file,'file',true],
 ['/etc/vjs-publication/checker.json','file',false],
 ['/opt/vjs-publication/check-one','file',false],
]){
 try{fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')continue;throw error;}
 protectedPath(file,0,kind,secret);
}
JS
printf '%s\n' 'vjs-checker ALL=(root) NOPASSWD: /opt/vjs-publication/check-one *' > "$stage/sudoers"
visudo -cf "$stage/sudoers" >/dev/null
docker image tag "$image" "vjs-verification:$revision"
install -d -m 0700 /var/lib/vjs-publication/check-jobs /var/lib/vjs-publication/check-evidence
install -d -m 0700 /etc/vjs-publication/preservation
target="/etc/vjs-publication/preservation/$preservation_digest.json"
if [ -e "$target" ]; then
  cmp "$stage/preservation.json" "$target" >/dev/null
else
  install -o root -g root -m 0600 "$stage/preservation.json" "$target"
fi
install -m 0600 /var/lib/vjs-publication/commissioning-private/register /etc/vjs-publication/denylist
cat > "$stage/check-one" <<EOF
#!/bin/sh
exec /usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/empty /usr/local/bin/node $release/dist/publication/checkWorker.js "\$@"
EOF
install -o root -g root -m 0755 "$stage/check-one" /opt/vjs-publication/check-one
install -o root -g root -m 0440 "$stage/sudoers" /etc/sudoers.d/vjs-checker
# Publish the complete settings only after their referenced inputs exist.
mv -f "$stage/checker.json" /etc/vjs-publication/checker.json
printf '%s\n' 'Isolated check worker installed. No signing key, publisher or bypass enabled.'
