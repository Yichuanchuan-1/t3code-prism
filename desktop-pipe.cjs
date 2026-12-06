// The only peer is the T3 desktop process started below. No listening socket.
const {spawn} = require("node:child_process");
const {readFileSync} = require("node:fs");
const path = require("node:path");

function connect(child, bundle, report) {
  const [writer, reader] = child.stdio.slice(3,5);
  const pending = new Map(), attached = new Set();
  let seq = 0, buffer = "";
  const isApp = url => {
    try {
      const u = new URL(url);
      return u.protocol === "t3code:" && u.host === "app" && !u.username && !u.password;
    } catch { return false; }
  };
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + " timed out")); }, 5000);
      pending.set(id, {resolve, reject, timer});
      writer.write(JSON.stringify({id, method, params, sessionId}) + "\0");
    });
  }
  const entry = `if (window === window.top && location.protocol === "t3code:" && location.host === "app") {
    const start = () => { ${bundle}\n T3PrismDesktop.startDesktopQuota(); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once:true});
    else start();
  }`;
  async function attach(t) {
    if (t.type !== "page" || !isApp(t.url) || attached.has(t.targetId)) return;
    attached.add(t.targetId);
    let session;
    try {
      session = (await send("Target.attachToTarget", {targetId:t.targetId, flatten:true})).sessionId;
      await send("Page.enable", {}, session);
      await send("Page.addScriptToEvaluateOnNewDocument", {source:entry}, session);
      const result = await send("Runtime.evaluate", {expression:entry, returnByValue:true}, session);
      if (result.exceptionDetails) throw new Error("Prism renderer entry failed");
      report("connected");
    } catch {
      attached.delete(t.targetId);
      if (session) await send("Target.detachFromTarget", {sessionId:session}).catch(()=>{});
      report("renderer-unavailable");
    }
  }
  reader.setEncoding("utf8");
  reader.on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const message = buffer.slice(0,end);
      buffer = buffer.slice(end+1);
      if (!message) continue;
      let m;
      try { m = JSON.parse(message); } catch { continue; }
      const request = pending.get(m.id);
      if (request) {
        clearTimeout(request.timer);
        pending.delete(m.id);
        if (m.error) request.reject(new Error("T3 desktop request declined"));
        else request.resolve(m.result);
      } else if (m.params?.targetInfo) void attach(m.params.targetInfo);
      else if (m.method === "Target.targetDestroyed") attached.delete(m.params.targetId);
    }
  });
  const close = () => {
    for (const r of pending.values()) { clearTimeout(r.timer); r.reject(new Error("T3 closed")); }
    pending.clear();
  };
  writer.on("error", close);
  reader.on("error", close);
  reader.on("close", close);
  send("Target.setDiscoverTargets", {discover:true,filter:[{type:"page"},{exclude:true}]}).catch(() => report("bridge-unavailable"));
}

if (require.main === module) {
  const fs = require("node:fs");
  const {exe, state, bundle} = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (!/^T3 Code(?: \(Beta\))?\.exe$/i.test(path.basename(exe))) throw new Error("Expected T3 Code Desktop");
  const child = spawn(exe, ["--remote-debugging-pipe"], {cwd:path.dirname(exe),stdio:["ignore","ignore","ignore","pipe","pipe"]});
  const report = phase => {
    try {
      const target = path.join(state, "bridge.json"), tmp = target + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({phase,pid:child.pid,at:new Date().toISOString()}));
      fs.renameSync(tmp,target);
    } catch {}
  };
  child.on("error", () => report("launch-failed"));
  connect(child, readFileSync(bundle,"utf8"), report);
}
module.exports = {connect};
