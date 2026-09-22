#!/bin/sh
# Administrator-only. Install only after independent commissioning has supplied
# protected policy and credentials; this never creates authority or a bypass.
set -eu
[ "$(id -u)" = 0 ] && [ "$#" = 1 ] || exit 1
revision=$1
case "$revision" in *[!0-9a-f]*|'') exit 1;; esac
[ "${#revision}" = 40 ]
release="/opt/vjs-publication/releases/$revision"
[ -f "$release/dist/publication/publisherService.js" ]
[ "$(id -nG vjs-publisher)" = vjs-publisher ]
[ "$(id -nG vjs-issuer)" = vjs-issuer ]
publisher_uid=$(id -u vjs-publisher)
[ "$publisher_uid" != 0 ]
# Use only the reviewed executable and fixed root-owned configuration. Validate
# all paths and bindings before installing a privileged launch capability.
/usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/empty /usr/local/bin/node --input-type=module - "$release" "$publisher_uid" <<'JS'
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const release=process.argv[2],uid=Number(process.argv[3]);
const load=name=>import(pathToFileURL(release+'/dist/publication/'+name+'.js').href);
const {PublisherSettingsSchema,protectedPath}=await load('publisherService');
const {installationDigest}=await load('installation');
const {policyDigest}=await load('permit');
protectedPath(release,0,'directory');
protectedPath('/etc/vjs-publication/publisher.json',0,'file');
const cfg=PublisherSettingsSchema.parse(JSON.parse(fs.readFileSync('/etc/vjs-publication/publisher.json','utf8')));
if(cfg.uid!==uid||cfg.policy.leanDirectory!==release+'/lean'||!cfg.policy.authority||
 cfg.policy.stateDirectory!=='/var/lib/vjs-publication/publisher/state'||
 cfg.keyFile!=='/var/lib/vjs-publication/publisher/github-app.pem'||
 cfg.policy.policy!==policyDigest(cfg.policy)||cfg.policy.verifier!==installationDigest(cfg.policy.leanDirectory))throw new Error('Publisher installation binding mismatch');
for(const file of ['config','HEAD'])protectedPath(cfg.mirror+'/'+file,0,'file');
for(const dir of [cfg.mirror,cfg.mirror+'/objects',cfg.mirror+'/refs',cfg.policy.leanDirectory])protectedPath(dir,0,'directory');
protectedPath(cfg.policy.stateDirectory,uid,'directory',true);
protectedPath(cfg.keyFile,uid,'file',true);
JS
/usr/sbin/runuser -u vjs-publisher -- /usr/bin/test -r /etc/vjs-publication/publisher.json
/usr/sbin/runuser -u vjs-publisher -- /usr/bin/test -r /var/lib/vjs-publication/publisher/github-app.pem
/usr/sbin/runuser -u vjs-publisher -- /usr/bin/test -w /var/lib/vjs-publication/publisher/state
# The installed command rejects every argument. The issuer can supply only stdin;
# it cannot inject a Node flag, executable, environment, policy or destination.
install -d -m 0755 /opt/vjs-publication
launcher=$(mktemp)
sudoers=$(mktemp)
trap 'rm -f -- "$launcher" "$sudoers"' EXIT HUP INT TERM
cat > "$launcher" <<WRAPPER
#!/bin/sh
set -eu
[ "\$(/usr/bin/id -u)" = 0 ] && [ "\$#" = 0 ] || exit 1
umask 077
cd /var/lib/vjs-publication/publisher
exec /usr/sbin/runuser -u vjs-publisher -- /usr/bin/env -i PATH=/opt/vjs-publication/toolchains/lean-4.33.1-linux/bin:/usr/local/bin:/usr/bin:/bin HOME=/var/lib/vjs-publication/publisher /usr/bin/timeout --signal=TERM --kill-after=10s 120s /usr/local/bin/node $release/dist/publication/publisherService.js
WRAPPER
printf '%s\n' 'vjs-issuer ALL=(root) NOPASSWD: /opt/vjs-publication/publish-one ""' > "$sudoers"
visudo -cf "$sudoers" >/dev/null
install -o root -g root -m 0755 "$launcher" /opt/vjs-publication/publish-one
install -o root -g root -m 0440 "$sudoers" /etc/sudoers.d/vjs-publisher
printf '%s\n' 'Protected publisher launcher installed. No GitHub bypass or new authority granted.'
