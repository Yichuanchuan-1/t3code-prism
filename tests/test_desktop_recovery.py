"""Windows integration checks using locally supplied stock T3 archives."""
import os
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest

from build import BASE, ROOT, catalog, entry, extract, filehash
from desktop import prepare
from desktop_shortcuts import manage


@unittest.skipUnless(os.name == "nt", "Windows desktop")
class RecoveryTest(unittest.TestCase):
    @unittest.skipUnless(os.getenv("PRISM_T3_DIR"), "Set PRISM_T3_DIR to the Windows T3 desktop install")
    def test_native_window_reloads_the_independent_plugin(self):
        desktop = Path(os.environ["PRISM_T3_DIR"])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            exe = next(p for p in desktop.glob("T3 Code*.exe") if not p.name.startswith("Uninstall"))
            for p in desktop.iterdir():
                if p == exe or p.suffix.lower() in {".pak", ".dll", ".bin", ".dat"}:
                    shutil.copyfile(p, root / p.name)
            shutil.copytree(desktop / "locales", root / "locales")
            resources = root / "resources"
            resources.mkdir()
            main = """
const {app, BrowserWindow, protocol} = require("electron"), fs = require("node:fs"), path = require("node:path");
const base = path.dirname(process.execPath);
app.setPath("userData", path.join(base, "profile"));
protocol.registerSchemesAsPrivileged([{scheme:"t3code",privileges:{standard:true,secure:true}}]);
app.whenReady().then(async () => {
  protocol.handle("t3code", () => new Response("<html></html>", {headers:{"content-type":"text/html"}}));
  const w = new BrowserWindow({show:false,webPreferences:{sandbox:true}});
  const active = () => w.webContents.executeJavaScript("document.documentElement.dataset.prismTest || null");
  async function ready() {
    for (let i=0;i<60;i++) {
      const result = await active();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve,100));
    }
    return false;
  }
  await w.loadURL("t3code://app/test");
  const first = await ready();
  const loaded = new Promise(resolve => w.webContents.once("did-finish-load",resolve));
  w.reload(); await loaded;
  const reloaded = await ready();
  await w.loadURL("data:text/html,preview");
  fs.writeFileSync(path.join(base,"result.json"), JSON.stringify([first,reloaded,await active()]));
  app.quit();
});
setTimeout(() => app.quit(), 20000);
"""
            blobs = {"package.json":b'{"name":"prism-test","version":"1.0.0","main":"main.cjs"}',
                     "main.cjs":main.encode()}
            files, body = {}, bytearray()
            for name, data in blobs.items():
                files[name] = {"offset":str(len(body)), "size":len(data)}
                body.extend(data)
            header = json.dumps({"files":files}).encode()
            padded = (len(header) + 3) // 4 * 4
            (resources / "app.asar").write_bytes(struct.pack("<4I",4,padded+8,padded+4,len(header)) +
                                                  header.ljust(padded,b"\0") + body)
            bundle = root / "quota.js"
            subprocess.run(["node", str(ROOT / "node_modules/esbuild/bin/esbuild"),
                            str(ROOT / "tests/quota-popup.mjs"), "--bundle", "--platform=browser",
                            "--target=chrome125", "--format=iife", "--global-name=T3PrismDesktop",
                            "--outfile=" + str(bundle)], check=True)
            config = root / "desktop.json"
            config.write_text(json.dumps({"exe":str(root / exe.name), "state":str(root), "bundle":str(bundle)}))
            subprocess.run(["node", str(ROOT / "desktop-pipe.cjs"), str(config)], check=True, timeout=30)
            self.assertEqual(json.loads((root / "result.json").read_text(encoding="utf-8")), ["ok","ok",None])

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
            versions = ("013", "014", "015") if os.getenv("PRISM_STOCK_015") else ("013", "014")
            for version in versions:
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
