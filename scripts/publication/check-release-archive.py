#!/usr/bin/env python3
"""Check a reviewed release before root extracts it. Never extract or run members."""
import posixpath
import sys
import tarfile


def validate(archive):
    private = {".court", ".codex", ".git"}
    paths = {}
    with tarfile.open(archive, "r:*") as source:
        for member in source:
            name = member.name
            while name.startswith("./"):
                name = name[2:]
            name = name.rstrip("/")
            if (not name or name.startswith("/") or "\\" in name
                    or any(ord(c) < 32 for c in name)
                    or any(p in ("", ".", "..") for p in name.split("/"))):
                raise ValueError("unsafe member path")
            if name.split("/")[0] in private:
                raise ValueError("private runtime or Git metadata in release")
            if name in paths:
                raise ValueError("duplicate member path")
            if not (member.isfile() or member.isdir() or member.issym()):
                raise ValueError("unsupported member type")
            if member.issym():
                target = member.linkname
                resolved = posixpath.normpath(posixpath.join(posixpath.dirname(name), target))
                if (not target or target.startswith("/") or "\\" in target
                        or any(ord(c) < 32 for c in target)
                        or resolved == ".." or resolved.startswith("../")
                        or resolved.split("/")[0] in private):
                    raise ValueError("unsafe symbolic link")
            paths[name] = member.issym()
    if not paths:
        raise ValueError("empty release")
    for name in paths:
        parts = name.split("/")
        if any(paths.get("/".join(parts[:i])) for i in range(1, len(parts))):
            raise ValueError("member beneath symbolic link")


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("one archive required")
        validate(sys.argv[1])
    except (ValueError, OSError, tarfile.TarError):
        # Archive names and contents may themselves contain private information.
        print("Reviewed release archive rejected before extraction", file=sys.stderr)
        sys.exit(1)
