"""Install and launch the independent Windows Prism desktop package."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

from build import ROOT, BASE_014, SUPPORTED_BASES, adapter_family, filehash
from install import closed, put
from desktop_shortcuts import shortcuts

# Published 0.1.14 builds from the manual installer (before the independent launcher).
MANUAL_014 = {
    "99a859f81e0f0076be61aeb71aa8c97e2910cb9deccd5bc3f6a0322cfaf7d915",
    "54b526c6c772ec896846af8555783c8f04056eaa488b499d611192b0cbdf2aa2",
    "7576f03d38a7e1c9ffe0a02252ef8b1d1581903b5a84407983b51ef9c4fc7b8c",
}


def read(path):
    return json.loads(path.read_text("utf-8"))


def write(path, value):
    stage = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        stage.write_text(json.dumps(value, ensure_ascii=False, indent=2), "utf-8")
        os.replace(stage, path)
    finally:
        stage.unlink(missing_ok=True)


@contextmanager
def shortcut_lock(state):
    import msvcrt
    with (state / "shortcuts.lock").open("a+b") as lock:
        msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        try:
            yield
        finally:
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def sources():
    for p in sorted(ROOT.iterdir()):
        if p.is_file() and (p.suffix in {".js", ".jsx", ".mjs", ".cjs", ".css", ".py", ".ps1", ".sql"} or
                            p.name in {"prism-glass.json", "NOTICE", "LICENSE", "package.json", "package-lock.json"}):
            if ".test." not in p.name:
                yield p
    for folder in ("vendor", "node_modules/esbuild", "node_modules/@esbuild/win32-x64"):
        base = ROOT / folder
        if not base.is_dir():
            raise ValueError("Missing " + folder + ". Run npm ci before installation.")
        yield from sorted(p for p in base.rglob("*") if p.is_file())


def install(app_dir, state):
    from win32com.client import Dispatch
    Dispatch("WScript.Shell")
    exe = next((app_dir / n for n in ("T3 Code (Beta).exe", "T3 Code.exe") if (app_dir / n).is_file()), None)
    if not exe or not (app_dir / "resources/server.asar").is_file():
        raise ValueError("Choose a T3 Code desktop installation")
    node = shutil.which("node")
    quiet = Path(sys.executable).with_name("pythonw.exe")
    if not node or not quiet.is_file():
        raise ValueError("Node.js and Windows Python with pythonw.exe are required")
    state.mkdir(parents=True, exist_ok=True)
    files = list(sources())
    fingerprint = hashlib.sha256()
    for src in files:
        fingerprint.update(src.relative_to(ROOT).as_posix().encode() + b"\0" + bytes.fromhex(filehash(src)))
    release = state / "packages" / fingerprint.hexdigest()
    release.parent.mkdir(exist_ok=True)
    if not release.exists():
        with tempfile.TemporaryDirectory(dir=release.parent) as tmp:
            stage = Path(tmp) / "package"
            for src in files:
                dst = stage / src.relative_to(ROOT)
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)
            subprocess.run([node, str(stage / "node_modules/esbuild/bin/esbuild"),
                            str(stage / "desktop-quota.mjs"), "--bundle", "--platform=browser",
                            "--target=chrome125", "--loader:.css=text", "--format=iife", "--global-name=T3PrismDesktop",
                            "--outfile=" + str(stage / "desktop-quota.js")], check=True)
            os.rename(stage, release)
    cfg = {"exe": str(exe), "state": str(state), "node": node, "pythonw":str(quiet),
           "bundle": str(release / "desktop-quota.js"), "package": str(release)}
    if (state / "desktop.json").is_file() and read(state / "desktop.json")["exe"] != str(exe):
        raise ValueError("This Prism profile already belongs to a different T3 installation")
    theme_dir = Path(os.environ.get("T3CODE_HOME") or Path.home() / ".t3") / "userdata/themes"
    theme_dir.mkdir(parents=True, exist_ok=True)
    theme = theme_dir / "prism-glass.json"
    if not theme.exists():
        put(release / theme.name, theme, filehash(release / theme.name))
    write(state / "desktop.json", cfg)
    with shortcut_lock(state):
        paths = shortcuts(state, cfg, "install")
        write(state / "watch.json", {"enabled":True, "paths":paths})
    start_watcher(cfg, state)
    print("Installed desktop launcher:", state)


def start_watcher(cfg, state):
    subprocess.Popen([cfg["pythonw"], str(Path(cfg["package"]) / "desktop.py"), "watch", "--state", str(state)],
                     creationflags=subprocess.CREATE_NO_WINDOW, stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def watch(state):
    import msvcrt
    with (state / "watch.lock").open("a+b") as lock:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return
        seen = None
        while True:
            try:
                settings = read(state / "watch.json")
                if not settings["enabled"]:
                    return
                cfg = read(state / "desktop.json")
                if Path(cfg["package"]) != ROOT:
                    break
                paths = [Path(p) for p in settings["paths"]]
                def stamps():
                    return [(p.stat().st_size, p.stat().st_mtime_ns) if p.is_file() else None for p in paths]
                current = stamps()
                if seen != current:
                    with shortcut_lock(state):
                        if not read(state / "watch.json")["enabled"]:
                            return
                        shortcuts(state, read(state / "desktop.json"), "repair")
                    seen = stamps()
                    write(state / "watch-status.json", {"phase":"watching", "pid":os.getpid()})
            except Exception as exc:
                write(state / "watch-status.json", {"phase":"retrying", "reason":str(exc)})
            time.sleep(12)
    start_watcher(cfg, state)


def cache_adapter(state, cfg, source, original):
    cache = state / "adapters" / Path(cfg["package"]).name / original
    candidate = cache / "server.prism.asar"
    manifest = cache / "manifest.json"
    if not (manifest.exists() and candidate.exists() and read(manifest)["original"] == original
            and filehash(candidate) == read(manifest)["candidate"]):
        package = Path(cfg["package"])
        env = {**os.environ, "PATH":str(Path(cfg["node"]).parent) + os.pathsep + os.environ.get("PATH", "")}
        subprocess.run([sys.executable, str(package / "build.py"), "--base", str(source), "--out", str(cache)],
                       cwd=package, env=env, creationflags=subprocess.CREATE_NO_WINDOW, check=True)
    wanted = read(manifest)["candidate"]
    if filehash(candidate) != wanted:
        raise ValueError("Built adapter verification failed")
    backup = state / "originals" / (original + ".asar")
    backup.parent.mkdir(exist_ok=True)
    if not backup.exists():
        put(source, backup, original)
    if filehash(backup) != original:
        raise ValueError("Original archive backup differs")
    return candidate, wanted


def prepare(state, cfg):
    exe = Path(cfg["exe"])
    live = exe.parent / "resources/server.asar"
    current = filehash(live)
    original = current
    source = live
    if current not in SUPPORTED_BASES:
        known_original = BASE_014 if current in MANUAL_014 else None
        for record in (state / "adapters").glob("*/*/manifest.json"):
            m = read(record)
            if m["candidate"] != current:
                continue
            known_original = m["original"]
            if record.parent.parent.name == Path(cfg["package"]).name:
                return {"mode":"full-adapter", "original":known_original, "installed":current}
        if known_original:
            original = known_original
            backups = [state / "originals" / (original + ".asar"),
                       live.with_name("server.before-prism-" + original[:12] + ".asar")]
            source = next((p for p in backups if p.is_file() and filehash(p) == original), None)
            if not source:
                return {"mode":"runtime", "installed":current, "adapter_error":"Original archive unavailable"}
    if original == current and not adapter_family(source, original):
        return {"mode":"runtime", "installed":current,
                "adapter_error":"This T3 build has different integration modules. Only the independent quota component is available."}
    if source != live and filehash(source) != original:
        return {"mode":"runtime", "installed":current}
    try:
        closed(exe.parent)
    except SystemExit:
        return {"mode":"waiting-for-normal-exit", "installed":current}
    candidate, wanted = cache_adapter(state, cfg, source, original)
    if wanted != current:
        closed(exe.parent)
        put(candidate, live, wanted, current)
    return {"mode":"full-adapter", "original":original, "installed":wanted}


def launch(state):
    import msvcrt
    cfg = read(state / "desktop.json")
    # Serialize concurrent launch checks. T3 owns its normal single-instance lifecycle.
    with (state / "launch.lock").open("a+b") as lock:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return
        try:
            try:
                result = prepare(state, cfg)
            except (Exception, SystemExit) as exc:
                result = {"mode":"runtime", "adapter_error":str(exc)}
            write(state / "recovery.json", result)
            runner = Path(cfg["package"]) / "desktop-pipe.cjs"
            if Path(cfg["node"]).is_file() and runner.is_file() and Path(cfg["bundle"]).is_file():
                subprocess.Popen([cfg["node"], str(runner), str(state / "desktop.json")], cwd=state,
                                 creationflags=subprocess.CREATE_NO_WINDOW, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                subprocess.Popen([cfg["exe"]], cwd=Path(cfg["exe"]).parent)
                write(state / "bridge.json", {"phase":"launcher-unavailable"})
        finally:
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "cache", "launch", "watch", "status", "restore", "disable"])
    parser.add_argument("--app-dir", type=Path)
    parser.add_argument("--base", type=Path)
    parser.add_argument("--state", type=Path, default=Path(os.environ["LOCALAPPDATA"]) / "T3Code-Prism")
    args = parser.parse_args()
    state = args.state.resolve()
    if args.action == "install":
        if not args.app_dir:
            parser.error("install requires --app-dir")
        install(args.app_dir.resolve(), state)
    elif args.action == "cache":
        if not args.base:
            parser.error("cache requires an original --base archive")
        digest = filehash(args.base)
        if not adapter_family(args.base, digest):
            raise ValueError("Unrecognized T3 adapter inputs")
        with shortcut_lock(state):
            _, wanted = cache_adapter(state, read(state / "desktop.json"), args.base.resolve(), digest)
        print("Adapter ready:", wanted)
    elif args.action == "launch":
        launch(state)
    elif args.action == "watch":
        watch(state)
    elif args.action == "disable":
        with shortcut_lock(state):
            write(state / "watch.json", {"enabled":False, "paths":[]})
            shortcuts(state, read(state / "desktop.json"), "disable")
            write(state / "watch-status.json", {"phase":"disabled"})
    elif args.action == "restore":
        cfg = read(state / "desktop.json")
        folder = Path(cfg["exe"]).parent
        closed(folder)
        current = filehash(folder / "resources/server.asar")
        for manifest in (state / "adapters").glob("*/*/manifest.json"):
            data = read(manifest)
            if data["candidate"] == current:
                put(state / "originals" / (data["original"] + ".asar"), folder / "resources/server.asar",
                    data["original"], current)
                break
        else:
            print("No matching installed adapter in this profile.")
    else:
        print(json.dumps({name: read(state / (name + ".json")) for name in ("desktop", "watch-status", "recovery", "bridge")
                          if (state / (name + ".json")).is_file()}, ensure_ascii=False, indent=2))
