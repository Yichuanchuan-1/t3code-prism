"""Fingerprint the packaged T3 server and renderer independently of ASAR packing."""
import hashlib
from pathlib import PurePosixPath
import re


# Build hashes vary even when a bundled module only acquired a new dependency URL.
# Normalize URLs in module specifiers, Vite asset lists, HTML and source-map trailers.
# Object keys, minified identifiers, template content and executable logic stay significant.
CHUNK_NAME = re.compile(r"^(.+)-[A-Za-z0-9_-]{8}(\.(?:m?js|css))$")
CHUNK_URL = re.compile(
    rb"""(["'`](?:\./|/assets/|assets/)|sourceMappingURL=)([\w.$-]+)-[A-Za-z0-9_-]{8}(\.(?:m?js|css))(?=["'`?\#]|\.map(?:\s|$))""")


def match_modules(archive, tree, offset, contracts):
    """Resolve each integration module by its verified body, allowing renamed chunks."""
    from build import entry, extract
    found = {}
    imports = set()
    for original, expected in contracts.items():
        directory, _, filename = original.rpartition("/")
        names = entry(tree, directory)["files"]
        match = CHUNK_NAME.fullmatch(filename)
        candidates = [filename] if not match else [
            n for n in names if (other := CHUNK_NAME.fullmatch(n)) and other.groups() == match.groups()]
        matches = []
        for candidate in candidates:
            node = names.get(candidate)
            if not node or "offset" not in node or node.get("unpacked") or node.get("link"):
                continue
            path = directory + "/" + candidate
            raw = extract(archive, tree, offset, path)
            if len(raw) != node["size"]:
                continue
            normalized = CHUNK_URL.sub(rb"\1\2-HASH\3", raw)
            if hashlib.sha256(normalized).hexdigest() == expected:
                matches.append(path)
                for reference in CHUNK_URL.finditer(raw):
                    prefix = reference[1]
                    if prefix == b"sourceMappingURL=":
                        continue
                    target = reference.group()[len(prefix):].decode("ascii")
                    parent = directory if prefix.endswith(b"./") else "apps/server/dist/client/assets"
                    imports.add(parent + "/" + target)
        if len(matches) != 1:
            return None
        found[original] = matches[0]
    # A matching importer does not establish that its referenced chunk still exists.
    # In particular, reject a mixture of old and new copies of a checked dependency.
    def logical(path):
        parent, _, name = path.rpartition("/")
        match = CHUNK_NAME.fullmatch(name)
        return (parent, *match.groups()) if match else path
    checked = {}
    for original, actual in found.items():
        checked.setdefault(logical(original), set()).add(actual)
    for path in imports:
        parent, _, name = path.rpartition("/")
        if name not in entry(tree, parent)["files"]:
            return None
        valid = checked.get(logical(path))
        if valid is not None and path not in valid:
            return None
    return found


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
