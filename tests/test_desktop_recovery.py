"""Windows integration checks using locally supplied stock T3 archives."""
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

from build import BASE, ROOT, catalog, entry, extract, filehash
from desktop import prepare
from desktop_shortcuts import manage


@unittest.skipUnless(os.name == "nt", "Windows desktop")
class RecoveryTest(unittest.TestCase):
    def test_vendor_shortcut_update_and_restore(self):
        from win32com.client import Dispatch
        shell = Dispatch("WScript.Shell")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state, menu, desktop, startup = [root / n for n in ("plugin", "menu", "desktop", "startup")]
            for folder in (state, menu, desktop, startup):
                folder.mkdir()
            cfg = {"exe":str(root / "T3 Code.exe"), "package":str(state),
                   "pythonw":str(Path(sys.executable).with_name("pythonw.exe"))}
            stock, custom = menu / "T3 Code.lnk", desktop / "T3 Code.lnk"
            for path, arguments in [(stock, ""), (custom, "--custom")]:
                link = shell.CreateShortcut(str(path))
                link.TargetPath, link.Arguments = cfg["exe"], arguments
                link.Save()
            original, edited = stock.read_bytes(), custom.read_bytes()
            manage(shell, state, cfg, "install", menu, desktop, startup)
            stock.write_bytes(original)
            manage(shell, state, cfg, "repair", menu, desktop, startup)
            self.assertEqual(shell.CreateShortcut(str(stock)).TargetPath.lower(), cfg["pythonw"].lower())
            self.assertEqual(custom.read_bytes(), edited)
            manage(shell, state, cfg, "disable", menu, desktop, startup)
            self.assertEqual(stock.read_bytes(), original)
            self.assertEqual(custom.read_bytes(), edited)

    @unittest.skipUnless(os.getenv("PRISM_STOCK_013") and os.getenv("PRISM_STOCK_014"),
                         "Set PRISM_STOCK_013 and PRISM_STOCK_014 to the original archives")
    def test_upgrade_then_changed_renderer(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state, live = root / "plugin", root / "resources/server.asar"
            state.mkdir()
            live.parent.mkdir()
            cfg = {"exe":str(root / "T3 Code.exe"), "package":str(ROOT), "node":shutil.which("node")}
            for version in ("013", "014"):
                stock = Path(os.environ["PRISM_STOCK_" + version])
                shutil.copyfile(stock, live)
                result = prepare(state, cfg)
                self.assertEqual(result["mode"], "full-adapter")
                self.assertEqual(filehash(live), result["installed"])
                self.assertEqual(prepare(state, cfg), result)
                self.assertEqual(filehash(state / "originals" / (result["original"] + ".asar")), filehash(stock))
                tree, offset = catalog(live)
                self.assertIn(b"ThreadRouteView-Prism-", extract(live, tree, offset, BASE + "index.html"))
            shutil.copyfile(stock, live)
            tree, offset = catalog(live)
            with live.open("r+b") as f:
                f.seek(offset + int(entry(tree, BASE + "index.html")["offset"]))
                f.write(b" ")
            altered = filehash(live)
            self.assertEqual(prepare(state, cfg)["mode"], "runtime")
            self.assertEqual(filehash(live), altered)
