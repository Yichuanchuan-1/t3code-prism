"""Install or restore a locally built Prism archive with T3 Code closed (Windows)."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from build import ROOT, SUPPORTED_BASES, adapter_family, filehash


def closed(app_dir):
    env = {**os.environ, "PRISM_TARGET_DIR": str(app_dir)}
    check = """$ErrorActionPreference='Stop'
$processes=Get-Process -Name 'T3 Code (Beta)','T3 Code' -ErrorAction SilentlyContinue
foreach ($p in $processes) {
    if ($p.Path -and [IO.Path]::GetDirectoryName($p.Path) -eq $env:PRISM_TARGET_DIR) {exit 7}
}
exit 0"""
    proc = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", check],
                          env=env, creationflags=subprocess.CREATE_NO_WINDOW)
    if proc.returncode == 7:
        raise SystemExit("Close this T3 Code installation normally, then run the command again.")
    proc.check_returncode()


def put(source, target, wanted, previous=None):
    """Verify a private staging copy and recheck the destination immediately before swapping."""
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".prism-", delete=False) as temp:
        stage = Path(temp.name)
    try:
        shutil.copyfile(source, stage)
        if filehash(stage) != wanted:
            raise ValueError(f"Copy verification failed for {source.name}")
        if previous is None:
            # On Windows rename fails if another installer has just created this path.
            os.rename(stage, target)
        else:
            if target.is_symlink() or filehash(target) != previous:
                raise ValueError(f"{target.name} changed during installation")
            os.replace(stage, target)
    finally:
        stage.unlink(missing_ok=True)


def apply(args):
    if os.name != "nt":
        raise SystemExit("This installer supports Windows x64.")
    app_dir = args.app_dir.resolve(strict=True)
    live = app_dir / "resources" / "server.asar"
    candidate = args.build_dir / "server.prism.asar"
    manifest = json.loads((args.build_dir / "manifest.json").read_text("utf-8"))
    base, patched = manifest["original"], manifest["candidate"]
    if live.is_symlink():
        raise ValueError("Redirected archive")
    current = filehash(live)
    if current not in {base, patched}:
        raise ValueError("Installed archive differs from this build. Check the T3 version and build folder.")
    closed(app_dir)
    backup = live.with_name(f"server.before-prism-{base[:12]}.asar")
    if base not in SUPPORTED_BASES:
        stock = live if current == base else backup
        if not stock.is_file() or filehash(stock) != base or not adapter_family(stock, base):
            raise ValueError("Unsupported T3 Code adapter")
    if args.restore:
        if current != base:
            if backup.is_symlink() or filehash(backup) != base:
                raise ValueError("Original backup does not match this installation")
            put(backup, live, base, current)
        print("Original T3 Code archive verified. Select a built-in theme to restore its appearance.")
        return
    if filehash(candidate) != patched:
        raise ValueError("Candidate differs from the local build manifest")
    if backup.exists():
        if backup.is_symlink() or filehash(backup) != base:
            raise ValueError("Existing backup differs from the original")
    elif current == base:
        put(live, backup, base)
    else:
        raise ValueError("The original archive backup is missing")
    source_theme = ROOT / "prism-glass.json"
    theme = args.theme_dir / source_theme.name
    theme_hash = filehash(source_theme)
    if theme.is_symlink() or (theme.exists() and filehash(theme) != theme_hash):
        raise ValueError("A different prism-glass.json is already present in the theme directory")
    theme.parent.mkdir(parents=True, exist_ok=True)
    created = not theme.exists()
    if created:
        put(source_theme, theme, theme_hash)
    try:
        if current != patched:
            closed(app_dir)
            put(candidate, live, patched, current)
    except BaseException:
        if created and theme.is_file() and not theme.is_symlink() and filehash(theme) == theme_hash:
            theme.unlink()
        raise
    print("Installed Prism. Start T3 Code and select Prism Glass in the appearance settings.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app-dir", type=Path, required=True, help="T3 directory containing resources/server.asar")
    parser.add_argument("--build-dir", type=Path, default=ROOT / "build")
    parser.add_argument("--theme-dir", type=Path, default=Path.home() / ".t3/userdata/themes")
    parser.add_argument("--restore", action="store_true")
    apply(parser.parse_args())
