import test from "node:test";
import assert from "node:assert/strict";
import {agentModelName, collectAgents, collectResults, duration, latestWork, visibleWork} from "./session-activity.mjs";
import {backgroundWork} from "./session-work.mjs";

const now = 1_800_000_000_000;
const oneHour = 60 * 60 * 1000;
const run = (id, status, start) => ({id, status, ordinal:start, startedAt:start, requestedAt:start});
const agent = (id, phase, end) => ({key:id, runId:"last", phase, started:now-20_000, finished:end});
const file = path => ({name:path.split("/").at(-1), path});

test("review separates human requests from passive waits and removes them once answered", () => {
  const projection={thread:{id:"root"},runs:[run("last","running",now-9000)],turnItems:[]};
  const review=extra=>visibleWork([],latestWork(projection,null,{activeRunId:"last",...extra}),now);
  for (const [kind,expected] of [["command","approval"],["file-change","approval"],["user_input","input"],["auth_refresh","auth"]]) {
    const state=review({pendingRuntimeRequest:{kind,createdAt:now-1000}});
    assert.equal(state.attention[0].action.kind,expected);
    assert.equal(state.attention[0].action.since,now-1000);
    assert.equal(state.active.length,0);
  }
  for (const extra of [{},{blockedOnThreadWait:true},{hasPendingApprovals:true,activeRunId:"old"},
    {hasPendingApprovals:true,pendingRuntimeRequest:{kind:"command",blocking:false}},
    {pendingRuntimeRequest:{kind:"command",createdAt:now-10000}},{pendingRuntimeRequest:{kind:"unknown"}}]) {
    assert.equal(review(extra).attention.length,0);
    assert.equal(review(extra).active.length,1);
  }
});

test("review uses only unresolved, executable requests from the current run", () => {
  const item={type:"approval_request",runId:"last",requestId:"q",status:"pending",requestKind:"file-change"};
  const review=(extra,record)=>visibleWork([],latestWork({thread:{id:"root"},runs:[run("last","running",now-9000)],
    turnItems:[{...item,...extra}],runtimeRequests:record ? [{id:"q",...record}] : []}),now).attention;
  assert.equal(review({})[0].action.subject,"file-change");
  assert.equal(review({type:"user_input_request"},{status:"pending"})[0].action.kind,"input");
  for (const status of ["resolved","cancelled","expired"]) assert.deepEqual(review({},{status}),[]);
  for (const extra of [{status:"completed"},{runId:"old"},{toolNonExecutionKind:"denied"},{completedAt:now},
    {type:"user_input_request",questionAnswer:{}}]) assert.deepEqual(review(extra),[]);
  assert.deepEqual(review({},{status:"pending",responseCapability:{type:"not_resumable"}}),[]);
});

test("a resolved request wins over a lagging thread summary and a new request can still appear", () => {
  const projection={thread:{id:"root"},runs:[run("last","running",now-9000)],turnItems:[],
    runtimeRequests:[{id:"q",status:"resolved"}]};
  const state=id=>latestWork(projection,null,{activeRunId:"last",pendingRuntimeRequest:{id,kind:"command"}});
  assert.equal(state("q").action,undefined);
  assert.equal(state("q2").action.kind,"approval");
});

test("review orders live child requests by age and keeps only current terminal problems", () => {
  const main={...agent("parent","waiting",null),waitLabel:"等待子线程"};
  const child=(id,kind,sec)=>({id,status:"waiting",activityRunStartedAt:now-10000,
    pendingRuntimeRequest:{kind,createdAt:now-sec*1000},lineage:{parentThreadId:"root",relationshipToParent:"subagent"}});
  const rows=collectAgents({threadId:"root",records:[],normalized:[],summaries:[
    child("input","user_input",2),child("approval","command",6),
    {...child("foreign","command",7),lineage:{parentThreadId:"other",relationshipToParent:"subagent"}}]});
  rows.push(agent("broken","failed",now-9000),agent("interrupted","interrupted",now-8000),
    {...agent("old","failed",now-5000),runId:"old"},agent("cancelled","cancelled",now),
    {...agent("manual","interrupted",now),stopRequested:true},agent("complete","completed",now-500));
  const state=visibleWork(rows,main,now);
  assert.deepEqual(state.attention.map(x=>x.key),["local/approval","local/input","interrupted","broken"]);
  assert.deepEqual(state.active,[main]);
  assert.equal(state.history[0].key,"complete");
  assert.deepEqual(visibleWork([],agent("main","interrupted",now),now).attention.map(r=>r.key),["main"]);
  assert.equal(visibleWork([],agent("main","failed",now),now).stopped,undefined);
  assert.equal(visibleWork([],agent("main","cancelled",now),now).attention.length,0);
});

test("a stale approval cannot attach to a new delegation and a resumed child leaves review", () => {
  const record={id:"assignment",threadId:"root",childThreadId:"child",runId:"last",kind:"subagent",
    status:"running",title:"任务",startedAt:now-3000};
  const check=(raw,summary)=>visibleWork(collectAgents({threadId:"root",records:[raw],normalized:[raw],
    summaries:[{id:"child",activityRunStatus:"running",...summary}]}),agent("parent","running",null),now);
  assert.deepEqual(check(record,{activityRunStartedAt:now-4000,hasPendingApprovals:true}).attention,[]);
  assert.equal(check(record,{activityRunStartedAt:now-2900,hasPendingApprovals:true}).attention.length,1);
  const retry=check({...record,status:"failed",completedAt:now-2000},{activityRunStartedAt:now-500});
  assert.deepEqual(retry.attention,[]);
  assert.equal(retry.active.length,2);
});

test("restart and ordinary startup switch to real work as provider events arrive", () => {
  const old = {...run("old","cancelled",now-720_000),completedAt:now-13_000};
  const resumed = {...run("retry","running",now-12_000),restartContinuationOfRunId:"old",workStartedAt:old.startedAt,userMessageId:"wake"};
  const probe = {thread:{id:"thread",title:"User request used as thread name"},runs:[old,resumed],messages:[
    {id:"wake",role:"user",text:"Continue where you left off. Your last turn was cut short.",notification:{source:{kind:"system"}}}],
    turnItems:[{runId:"old",type:"command_execution",status:"running",input:"old-task"}]};
  assert.equal(latestWork(probe,null).title,"已续跑，等待模型上报活动");
  assert.equal(duration(latestWork(probe,null),now),"12 分 0 秒");
  const event = (type,status,extra) => ({id:type,runId:"retry",type,status,...extra});
  const plan=event("todo_list","running",{steps:[{status:"pending",text:"Next step"},{status:"running",text:"Validate report"}]});
  const thought=event("reasoning","running",{text:"private reasoning",startedAt:now-5000});
  const command=event("command_execution","running",{startedAt:now-2250,title:"Ran command",input:"python verify.py --private-argument"});
  probe.turnItems.push(thought); assert.equal(latestWork(probe,null).title,"正在分析");
  probe.turnItems.push(plan); assert.equal(latestWork(probe,null).title,"Validate report");
  probe.turnItems.push(command); const operation=latestWork(probe,null);
  assert.equal(operation.title,"运行 verify.py"); assert.equal(duration(operation,now),"2 秒");
  command.status="completed"; command.completedAt=now; assert.equal(latestWork(probe,null).title,"Validate report");
  plan.steps[1].status="completed";thought.status="completed";
  assert.equal(latestWork(probe,null).previous,"运行 verify.py");
  probe.turnItems.push(event("assistant_message","running",{text:"draft text",startedAt:now}));
  assert.equal(latestWork(probe,null).title,"正在生成回复");
  const approval={activeRunId:"retry",hasPendingApprovals:true,pendingRuntimeRequest:{kind:"command",blocking:true}};
  assert.equal(latestWork(probe,null,approval).title,"等待审批");
  resumed.status="completed";resumed.completedAt=now;
  assert.equal(latestWork(probe,null).title,"运行 verify.py");
});

test("file and tool operations use structured targets and ignore non-executions", () => {
  const runInfo=run("r","running",now-6000);
  const p={thread:{id:"p",title:"Prompt"},runs:[runInfo],messages:[],turnItems:[
    {runId:"r",id:"read",type:"dynamic_tool",status:"running",toolName:"Read",input:{Path:"/C:/Demo/notes.md"},startedAt:now-2000},
    {runId:"r",id:"declined",type:"command_execution",status:"running",toolNonExecutionKind:"declined",input:"ignored"}]};
  assert.equal(latestWork(p,null).title,"读取 notes.md");
  p.turnItems.push({runId:"r",id:"edit",type:"file_change",status:"running",fileName:"D:\\Demo\\result.md"});
  assert.equal(latestWork(p,null).title,"修改 result.md");
  p.turnItems.push({runId:"r",id:"send",type:"dynamic_tool",status:"running",toolName:"t3-code.t3_thread_send",input:{message:"Private directive"}});
  assert.equal(latestWork(p,null).title,"向线程发送消息");
});

test("command rows name the invoked operation inside a shell without reading quoted prose as commands", () => {
  const title=(input, label="Ran command")=>latestWork({thread:{id:"example"},runs:[run("r","running",now)],
    turnItems:[{runId:"r",type:"command_execution",status:"running",input,title:label}]},null).title;
  assert.equal(title("Set-Location 'D:\\Work; Area'; python -u verify.py --quiet"),"运行 verify.py");
  assert.equal(title("\"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\" -Command \"Get-Content -LiteralPath 'D:\\Test\\result.log'\""),"读取 result.log");
  assert.equal(title("$root='D:\\Temp'; Get-ChildItem -LiteralPath $root"),"列出目录内容");
  assert.equal(title("Write-Output 'info; python hidden.py'"),"运行 Write-Output");
  assert.equal(title("python -c \"print('not-a-script.py')\""),"运行 python");
  assert.equal(title(null,"检查构建结果"),"检查构建结果");
});

test("a reused child keeps its latest assignment and its previous completed job", () => {
  const make=(id,title,status,start,end)=>({id,threadId:"parent",childThreadId:"one",providerInstanceId:"codex",driver:"codex",
    kind:"subagent",runId:id+"-run",title,prompt:"Private assignment prompt",status,startedAt:start,updatedAt:end??start,completedAt:end});
  const old=make("first","First job","completed",now-140000,now-90000);
  const newer=make("second","Second job","running",now-5000,null);
  for(const records of [[old,newer],[newer,old]]){
    const rows=collectAgents({threadId:"parent",records,normalized:records,summaries:[
      {id:"one",activityRunStatus:"running",latestRunRequestedAt:now-5100,activityRunStartedAt:now-4900,title:"Private thread title"}]});
    const {active,recent}=visibleWork(rows,null,now);
    assert.deepEqual(active.map(r=>r.title),["Second job"]);
    assert.equal(recent.title,"First job");
  }
  const unnamed={...newer,title:null};
  const [child]=collectAgents({threadId:"parent",records:[unnamed],normalized:[{...unnamed,title:unnamed.prompt}],summaries:[{id:"one",title:"Private thread title"}]});
  assert.equal(child.title,"子智能体");
});

test("a waiting Gemini main and its active GPT and Gemini children all keep their own identities", () => {
  const mainRun={...run("live","running",now-15000),providerInstanceId:"google-2",
    modelSelection:{instanceId:"google-2",model:"gemini-4-neon"}};
  const main=latestWork({thread:{id:"root"},runs:[mainRun],messages:[],turnItems:[]},null,
    {activeRunId:"live",blockedOnThreadWait:true});
  const child=(id,driver,provider,model)=>({id,threadId:"root",childThreadId:id+"-thread",kind:"subagent",status:"running",
    title:id,startedAt:now-2000,driver,providerInstanceId:provider,modelSelection:{instanceId:provider,model}});
  const records=[child("review","codex","code","gpt-6.2-astra"),child("edit","antigravity","google-2","gemini-4-carbon")];
  const agents=collectAgents({threadId:"root",records,normalized:records,summaries:[]});
  const {active}=visibleWork(agents,main,now);
  assert.deepEqual([main.title,main.phase],["等待子线程","waiting"]);
  assert.deepEqual(active.map(row=>agentModelName(row)),["Gemini 4 Neon","Gemini 4 Carbon","GPT-6.2 Astra"]);
  assert.equal(agentModelName(agents[0],{models:[{slug:"gpt-6.2-astra",name:"Astra 6.2"}]}),"GPT · Astra 6.2");
  const unattributed=backgroundWork([{kind:"subagent",taskId:"remote"}],main,[])[0];
  assert.equal(unattributed.providerId,undefined);
  assert.equal(agentModelName(unattributed),"");
});

test("history includes confirmed native idle completions and one last completed assignment per reused thread", () => {
  const record=(id,local,status,start,end,driver="codex")=>({id,childThreadId:local,threadId:"root",kind:"subagent",
    driver,providerInstanceId:driver,status,startedAt:start,completedAt:end,updatedAt:end??start,title:id});
  const records=[
    record("older","reused","completed",now-11000,now-10000),record("latest","reused","completed",now-9000,now-8000),
    record("again","reused","running",now-1000,null),record("native","native-chat","idle",now-7000,now-5000,"antigravity"),
    record("idle-only","untimed","idle",now-5000,null),record("failure","failed-chat","failed",now-2000,now-1000),
    record("interrupted","stopped","interrupted",now-3000,now-1600)];
  const native={id:"native-chat",providerInstanceId:"antigravity",modelSelection:{instanceId:"antigravity",model:"gemini-4-neon"}};
  for (const input of [records,records.toReversed()]) {
    const entries=collectAgents({threadId:"root",records:input,normalized:input,summaries:[native]});
    const {active,history}=visibleWork(entries,null,now+oneHour);
    assert.deepEqual(active.map(row=>row.title),["again"]);
    assert.deepEqual(history.map(row=>[row.local,row.title]),[["native-chat","native"],["reused","latest"]]);
    assert.equal(agentModelName(history[0]),"Gemini 4 Neon");
  }
});

test("early subagent events and nested threads join only their own conversation", () => {
  const item={type:"subagent",id:"event",subagentId:"id",threadId:"root",childThreadId:"direct",title:"Inspect output",
    status:"running",driver:"codex",providerInstanceId:"code",startedAt:now-4000};
  const summary=(id,parent,extra={})=>({id,status:"running",activityRunStartedAt:now-2000,providerInstanceId:"google",
    modelSelection:{instanceId:"google",model:"gemini-4-neon"},lineage:{parentThreadId:parent,relationshipToParent:"subagent",...extra}});
  const summaries=[summary("nested","direct"),summary("side","direct",{sideChat:true}),summary("other","outside"),
    summary("side-child","side")];
  const args={threadId:"root",records:[],normalized:[],turnItems:[item,{...item,threadId:"other",subagentId:"foreign"}],summaries};
  assert.deepEqual(visibleWork(collectAgents(args),null,now).active.map(r=>r.local),["direct","nested"]);
  const canonical={...item,id:"id",kind:"subagent",title:"Verified assignment"};
  const rows=collectAgents({...args,normalized:[canonical],records:[canonical]});
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.local==="direct").title,"Verified assignment");
});

test("a provider background process survives the foreground turn and known tasks are not duplicated", () => {
  const main={itemId:"fg",providerId:"codex"};
  const wait={kind:"subagent",taskId:"worker",childThreadId:"child",description:"Private delegation prompt"};
  const tasks=[{kind:"command",taskId:"bg",command:"git status",itemId:"background-event"},
    {kind:"command",taskId:"fg",command:"npm test"},wait,{kind:"command",taskId:"bg"}];
  const item={id:"background-event",status:"running",type:"command_execution",input:"git status",startedAt:now-7000};
  const rows=backgroundWork(tasks,main,[{local:"child",phase:"running"}],[item]);
  assert.deepEqual(rows.map(r=>r.title),["运行 git status"]);
  assert.equal(duration(rows[0],now),"7 秒");
  assert.deepEqual(backgroundWork([wait],main,[{local:"child",phase:"completed"}]).map(r=>r.title),["子智能体"]);
});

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

test("completed threads stay ordered and accessible when the parent resumes later", () => {
  const rows=[agent("a","running"),agent("b","waiting"),agent("old","completed",now-9000),
    agent("new","completed",now-2000),agent("failure","failed",now-1000)];
  const main={...agent("parent","completed",now-100),requested:now-30_000};
  assert.equal(visibleWork(rows,main,now).active.length,2);
  assert.equal(visibleWork(rows,main,now).recent.key,"new");
  assert.equal(visibleWork([],main,now).recent.key,"parent");
  assert.deepEqual(visibleWork(rows,main,now+oneHour).history.map(r=>r.key),["new","old"]);
  assert.equal(visibleWork(rows,{...main,phase:"running"},now+oneHour).recent.key,"new");
});

test("a new turn with only a user message reports the run stage", () => {
  const main=latestWork({thread:{id:"parent",title:"Project"},runs:[{...run("r","running",now),userMessageId:"m"}],
    turnItems:[{runId:"r",type:"user_message",messageId:"m",text:"Build a preview"}],
    messages:[{id:"m",text:"Build a preview"}]},null);
  assert.equal(main.title,"等待模型上报活动");
  assert.deepEqual(main.deliveredTasks,[]);
});

test("a completion delivery in a separate parent run preserves the actual child, its siblings and handed-off files", () => {
  const deliveryText="Delegated task node:example (Review) in child thread thread:example completed.";
  const parent={...run("wake","completed",now-2_000),userMessageId:"delivery",completedAt:now};
  const state={thread:{id:"parent",title:"Review the release"},runs:[{...run("origin","completed",now-80_000),userMessageId:"request"},parent],
    messages:[{id:"request",text:"Check the release notes"},{id:"delivery",text:deliveryText,delegatedCompletion:{parentRunId:"origin",taskIds:["agent-a"]}}],
    turnItems:[{runId:"wake",type:"user_message",messageId:"delivery",text:deliveryText}]};
  const main=latestWork(state,null);
  assert.equal(main.title,"本轮运行完成");
  const raw={id:"agent-a",threadId:"parent",runId:"origin",childThreadId:"child",driver:"codex",providerInstanceId:"codex",
    title:"Review the citations",prompt:"Check the citations",status:"completed",startedAt:now-29_000,completedAt:now-9_000,updatedAt:now-9_000,result:"result.md"};
  const [child]=collectAgents({threadId:"parent",records:[raw],normalized:[raw],summaries:[{id:"child",title:"Review the citations"}]});
  assert.equal(child.title,"Review the citations");
  const working={...agent("sibling","running"),runId:"origin",title:"Prepare figures"};
  const {active,recent}=visibleWork([child,working],main,now);
  assert.deepEqual(active.map(r=>r.key),["sibling"]);
  assert.equal(recent.local,"child");
  assert.equal(duration(recent,now),"20 秒");
  assert.equal(visibleWork([child],main,now+oneHour).recent.local,"child");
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
