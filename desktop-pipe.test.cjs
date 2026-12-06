const test = require("node:test");
const assert = require("node:assert/strict");
const {PassThrough} = require("node:stream");
const {connect} = require("./desktop-pipe.cjs");

test("the desktop pipe loads one T3 page and ignores web previews and subframes", async () => {
  const writes = new PassThrough(), replies = new PassThrough(), commands = [], phases = [];
  function signal(message) { replies.write(JSON.stringify(message) + "\0"); }
  writes.on("data", chunk => {
    const cmd = JSON.parse(chunk.toString().slice(0,-1));
    commands.push(cmd);
    queueMicrotask(() => signal({id:cmd.id, result:cmd.method === "Target.attachToTarget" ? {sessionId:"s"} : {}}));
  });
  connect({stdio:[null,null,null,writes,replies]}, "var T3PrismDesktop = {};", p => phases.push(p));
  for (const [type,url] of [["page","https://example.test"],["iframe","t3code://app/"],
    ["page","t3code://app.example.test/"],["page","t3code://app/"],["page","t3code://app/thread"]]) {
    signal({method:"Target.targetInfoChanged", params:{targetInfo:{targetId:"t",type,url}}});
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(commands.map(c => c.method), ["Target.setDiscoverTargets","Target.attachToTarget","Page.enable",
    "Page.addScriptToEvaluateOnNewDocument","Runtime.evaluate"]);
  assert.deepEqual(phases,["connected"]);
  assert.match(commands[3].params.source, /window === window.top/);
  replies.end();
  writes.end();
});
