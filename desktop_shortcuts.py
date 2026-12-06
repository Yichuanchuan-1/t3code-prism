"""Manage only the current user's Prism and uncustomized T3 shell links."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess

from build import filehash


def shortcuts(state, cfg, mode):
    from win32com.client import Dispatch
    shell = Dispatch("WScript.Shell")
    return manage(shell, state, cfg, mode, *(Path(shell.SpecialFolders(k)) for k in ("Programs", "Desktop", "Startup")))


def manage(shell, state, cfg, mode, menu, desktop, startup):
    quiet = cfg["pythonw"]
    exe = cfg["exe"]
    package = Path(cfg["package"])
    def args(action):
        return subprocess.list2cmdline([str(package / "desktop.py"), action, "--state", str(state)])

    if mode != "repair":
        for folder, action, label in [(menu, "launch", "T3 Code Prism desktop launcher"),
                                      (startup, "watch", "T3 Code Prism shortcut maintenance")]:
            path = folder / "T3 Code Prism.lnk"
            link = shell.CreateShortcut(str(path))
            if path.exists() and (link.Description != label or
                                  str(state).casefold() not in link.Arguments.casefold()):
                raise ValueError("Shortcut in use: " + str(path))
            if mode == "disable":
                if path.is_file() and link.TargetPath.casefold() == quiet.casefold() and link.Arguments == args(action):
                    path.unlink()
                continue
            link.TargetPath = quiet
            link.Arguments = args(action)
            link.IconLocation = exe + ",0"
            link.WorkingDirectory = str(state)
            link.Description = label
            link.Save()

    backup = state / "shortcuts"
    backup.mkdir(exist_ok=True)
    paths = [folder / name for folder in dict.fromkeys((menu,desktop))
             for name in ("T3 Code (Beta).lnk", "T3 Code.lnk")]
    for path in paths:
        if not path.is_file() or path.is_symlink():
            continue
        key = hashlib.sha256(os.path.normcase(str(path)).encode()).hexdigest()[:20]
        original = backup / (key + ".lnk")
        digest = backup / (key + ".sha256")
        managed = digest.exists() and digest.read_text("ascii") == filehash(path)
        link = shell.CreateShortcut(str(path))
        if mode == "disable":
            if managed and original.is_file():
                shutil.copyfile(original, path)
            continue
        if managed and link.TargetPath.casefold() == quiet.casefold() and link.Arguments == args("launch"):
            continue
        if not managed:
            if link.TargetPath.casefold() != exe.casefold() or link.Arguments:
                continue
            shutil.copyfile(path, original)
        if not link.IconLocation or link.IconLocation == ",0":
            link.IconLocation = exe + ",0"
        link.TargetPath = quiet
        link.Arguments = args("launch")
        link.Save()
        digest.write_text(filehash(path), "ascii")
    return list(map(str, paths))
