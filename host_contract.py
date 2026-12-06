"""Fingerprint the packaged T3 server and renderer independently of ASAR packing."""
import hashlib
from pathlib import PurePosixPath


def code_digest(archive, tree, offset):
    files = tree["files"]["apps"]["files"]["server"]["files"]
    digest = hashlib.sha256()
    def visit(handle, name, node):
        if "files" in node:
            for child, value in sorted(node["files"].items()):
                visit(handle, name + "/" + child, value)
            return
        if PurePosixPath(name).suffix not in {".js", ".mjs", ".cjs", ".html", ".css", ".wasm", ".json"}:
            return
        if "offset" not in node or node.get("unpacked") or node.get("link"):
            raise ValueError("Unrecognized T3 resource layout")
        if not isinstance(node.get("size"), int) or node["size"] < 0 or int(node["offset"]) < 0:
            raise ValueError("Invalid packaged resource extent")
        handle.seek(offset + int(node["offset"]))
        remaining = node["size"]
        content = hashlib.sha256()
        while remaining:
            chunk = handle.read(min(remaining, 1024 * 1024))
            if not chunk:
                raise ValueError("Incomplete T3 resource")
            content.update(chunk)
            remaining -= len(chunk)
        digest.update(name.encode() + b"\0" + content.digest())
    with archive.open("rb") as handle:
        visit(handle, "dist", files["dist"])
        if "package.json" in files:
            visit(handle, "package.json", files["package.json"])
    return digest.hexdigest()
