#!/bin/sh
# Run as the publisher host administrator. No service is enabled by this script.
set -eu
[ "$(id -u)" = 0 ] || { echo 'Host administration is required' >&2; exit 1; }
install -d -m 0755 /opt/vjs-publication /opt/vjs-publication/releases /opt/vjs-publication/toolchains
install -d -m 0711 /var/lib/vjs-publication
for role in court checker issuer publisher; do
  user="vjs-$role"
  if ! getent passwd "$user" >/dev/null; then
    useradd --system --user-group --home-dir "/var/lib/vjs-publication/$role" --shell /usr/sbin/nologin "$user"
  fi
  [ "$(getent passwd "$user" | cut -d: -f7)" = /usr/sbin/nologin ] || { echo "Unexpected existing account: $user" >&2; exit 1; }
  [ "$(id -u "$user")" != 0 ] && [ "$(id -nG "$user")" = "$user" ] || { echo 'Unexpected service privileges' >&2; exit 1; }
  install -d -m 0700 -o "$user" -g "$user" "/var/lib/vjs-publication/$role"
done
# Download the pinned official compiler; do not execute a remote installer script.
archive=/opt/vjs-publication/toolchains/lean-4.33.1-linux.tar.zst
if [ ! -d /opt/vjs-publication/toolchains/lean-4.33.1-linux ]; then
  curl --fail --location --retry 2 --output "$archive" https://github.com/leanprover/lean4/releases/download/v4.33.1/lean-4.33.1-linux.tar.zst
  echo '890afd185370f85666025b883914ab4f4b339136f8c96167b69cfb62aecaf235  /opt/vjs-publication/toolchains/lean-4.33.1-linux.tar.zst' | sha256sum --check
  unpack=$(mktemp -d /opt/vjs-publication/toolchains/.unpack-XXXXXXXX)
  trap 'rm -rf -- "$unpack"' EXIT HUP INT TERM
  tar --zstd -xf "$archive" -C "$unpack" --no-same-owner
  mv "$unpack/lean-4.33.1-linux" /opt/vjs-publication/toolchains/
  rmdir "$unpack"
  trap - EXIT HUP INT TERM
  rm "$archive"
fi
/opt/vjs-publication/toolchains/lean-4.33.1-linux/bin/lean --version
printf '%s\n' 'Host identities and pinned compiler prepared. Publisher remains disabled.'
