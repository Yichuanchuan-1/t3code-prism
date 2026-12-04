import test from "node:test";
import assert from "node:assert/strict";
import {collectAgents, collectResults, duration, latestWork, recentWindow, visibleWork} from "./session-activity.mjs";

const now = 1_800_000_000_000;
const run = (id, status, start) => ({id, status, ordinal:start, startedAt:start, requestedAt:start});
const agent = (id, phase, end) => ({key:id, runId:"last", phase, started:now-20_000, finished:end});
const file = path => ({name:path.split("/").at(-1), path});

test("an active parent wins over a queued follow-up, then a settled native run supplies its artifacts", () => {
  const older=run("old","completed",now-120_000), active=run("last","running",now-20_000);
  const state={thread:{id:"parent",title:"主题"}, runs:[older,active,run("next","queued",now-2_000)],messages:[],turnItems:[
    {runId:"old",type:"dynamic_tool",status:"running",title:"旧任务"},
    {runId:"last",type:"dynamic_tool",status:"running",title:"核对表 3"},
  ]};
  assert.equal(latestWork(state,null).title,"核对表 3");
  const done=latestWork({...state,runs:[older,{...active,status:"completed",completedAt:now-4_000}]},null);
  assert.equal(done.key,"last");
  assert.equal(duration(done,now+55_000),"16 秒");
  assert.equal(duration({...done,started:null},now),"");
});

test("a previous child run cannot replace a live delegation's provider, title or time", () => {
  const raw={id:"a",threadId:"parent",runId:"last",kind:"subagent",childThreadId:"child",providerInstanceId:"antigravity",
    driver:"antigravity",title:"核对单位",startedAt:now-50_000,updatedAt:now-1000,completedAt:null,status:"running"};
  const projection = collectAgents({threadId:"parent", records:[raw],normalized:[raw],
    summaries:[{id:"child",providerInstanceId:"old-connection",status:"completed",latestRunStartedAt:now-20_000,latestRunCompletedAt:now-10_000}]});
  assert.equal(projection[0].providerId,"antigravity");
  assert.equal(projection[0].phase,"running");
  assert.equal(duration(projection[0],now),"50 秒");
});

test("keeps the newest successful child in its settled parent and ages it out of running work", () => {
  const rows=[agent("a","running"),agent("b","waiting"),agent("old","completed",now-9000),
    agent("new","completed",now-2000),agent("failure","failed",now-1000)];
  const main={...agent("parent","completed",now-100),requested:now-30_000};
  assert.equal(visibleWork(rows,main,now).active.length,2);
  assert.equal(visibleWork(rows,main,now).recent.key,"new");
  assert.equal(visibleWork([],main,now).recent.key,"parent");
  assert.equal(visibleWork(rows,main,now+recentWindow).recent.key,"new");
  assert.equal(visibleWork(rows,{...main,phase:"running"},now+recentWindow).recent,undefined);
});

test("an ordinary user request has its own title and no delivery references", () => {
  const main=latestWork({thread:{id:"parent",title:"Project"},runs:[{...run("r","running",now),userMessageId:"m"}],
    turnItems:[{runId:"r",type:"user_message",messageId:"m",text:"Build a preview"}],
    messages:[{id:"m",text:"Build a preview"}]},null);
  assert.equal(main.title,"Build a preview");
  assert.deepEqual(main.deliveredTasks,[]);
});

test("a completion delivery in a separate parent run preserves the actual child, its siblings and handed-off files", () => {
  const deliveryText="Delegated task node:example (Review) in child thread thread:example completed.";
  const parent={...run("wake","completed",now-2_000),userMessageId:"delivery",completedAt:now};
  const state={thread:{id:"parent",title:"Review the release"},runs:[{...run("origin","completed",now-80_000),userMessageId:"request"},parent],
    messages:[{id:"request",text:"Check the release notes"},{id:"delivery",text:deliveryText,delegatedCompletion:{parentRunId:"origin",taskIds:["agent-a"]}}],
    turnItems:[{runId:"wake",type:"user_message",messageId:"delivery",text:deliveryText}]};
  const main=latestWork(state,null);
  assert.equal(main.title,"Check the release notes");
  const raw={id:"agent-a",threadId:"parent",runId:"origin",childThreadId:"child",driver:"codex",providerInstanceId:"codex",
    title:deliveryText,prompt:"Check the citations",status:"completed",startedAt:now-29_000,completedAt:now-9_000,updatedAt:now-9_000,result:"result.md"};
  const [child]=collectAgents({threadId:"parent",records:[raw],normalized:[raw],summaries:[{id:"child",title:"Review the citations"}]});
  assert.equal(child.title,"Review the citations");
  const working={...agent("sibling","running"),runId:"origin",title:"Prepare figures"};
  const {active,recent}=visibleWork([child,working],main,now);
  assert.deepEqual(active.map(r=>r.key),["sibling"]);
  assert.equal(recent.local,"child");
  assert.equal(duration(recent,now),"20 秒");
  assert.equal(visibleWork([child],main,now+recentWindow+1).recent.local,"child");
  assert.deepEqual(collectResults(main,state.messages,recent,body=>[file(body)],file).map(f=>f.name),["result.md"]);
  assert.deepEqual(collectResults(main,state.messages,{...recent,agentId:"unrelated",runId:"elsewhere"},body=>[file(body)],file),[]);
});

test("collects only this turn's final handoff, including attachments and deduplicating local paths", () => {
  const main={runId:"last",phase:"completed",items:[{type:"assistant_message",phase:"final_answer",messageId:"end"}]};
  const m=(id,runId,role,text,extra={})=>({id,runId,role,text,...extra});
  const messages=[m("old","old","assistant","old.txt"),m("user","last","user","input.pdf"),m("log","last","assistant","temporary.md"),
    m("end","last","assistant","result.md",{attachments:[{name:"plot.png",id:"img"}]})];
  const paths=collectResults(main,messages,{runId:"last",result:"result.md"},body=>[file(body)],file);
  assert.deepEqual(paths.map(v=>v.name),["plot.png","result.md"]);
  assert.deepEqual(collectResults({...main,phase:"running"},messages,null,body=>[file(body)],file),[]);
});
test("only confirmed writes can backfill a result when there is no final link", () => {
  const edits=(type,status,changes)=>({type,status,changes:changes.map(([operation,path])=>({operation,path}))});
  const main={runId:"last",phase:"completed",items:[
    edits("file_change","completed",[["add","new.md"],["delete","obsolete.md"]]),
    edits("file_change","failed",[["add","undelivered.md"]]),edits("dynamic_tool","completed",[["read","context.md"]])]};
  assert.deepEqual(collectResults(main,[],null,()=>[],file).map(v=>v.name),["new.md"]);
});
