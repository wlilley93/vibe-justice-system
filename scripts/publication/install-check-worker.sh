#!/bin/sh
# Administrator-only. Requires an already reviewed read-only release and private
# object mirror. Grants only the fixed check worker, never Docker or a shell.
set -eu
[ "$(id -u)" = 0 ] && [ "$#" = 2 ] || exit 1
revision=$1
image=$2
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
docker image tag "$image" "vjs-verification:$revision"
install -d -m 0755 /etc/vjs-publication
install -d -m 0700 /var/lib/vjs-publication/check-jobs /var/lib/vjs-publication/check-evidence
install -m 0600 /var/lib/vjs-publication/commissioning-private/register /etc/vjs-publication/denylist
cat > /etc/vjs-publication/checker.json <<EOF
{"image":"$image","mirror":"/var/lib/vjs-publication/objects.git","release":"$release","lean":"/opt/vjs-publication/toolchains/lean-4.33.1-linux","work":"/var/lib/vjs-publication/check-jobs","evidence":"/var/lib/vjs-publication/check-evidence","denylist":"/etc/vjs-publication/denylist","timeoutMs":180000}
EOF
chmod 0644 /etc/vjs-publication/checker.json
cat > /opt/vjs-publication/check-one <<EOF
#!/bin/sh
exec /usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/empty /usr/local/bin/node $release/dist/publication/checkWorker.js "\$@"
EOF
chmod 0755 /opt/vjs-publication/check-one
temporary=$(mktemp)
trap 'rm -f -- "$temporary"' EXIT HUP INT TERM
printf '%s\n' 'vjs-checker ALL=(root) NOPASSWD: /opt/vjs-publication/check-one *' > "$temporary"
visudo -cf "$temporary" >/dev/null
install -m 0440 "$temporary" /etc/sudoers.d/vjs-checker
printf '%s\n' 'Isolated check worker installed. No signing key, publisher or bypass enabled.'
