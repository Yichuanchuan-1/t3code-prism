// Only provider work records and run state may supply a displayed activity name.
const firstLine = value => typeof value === "string" ? value.trim().split(/\r?\n/u, 1)[0] : "";
const filename = value => firstLine(value).split(/[\\/]/u).filter(Boolean).at(-1) || "";
const executing = item => ["running", "in_progress", "waiting"].includes(item.status) && !item.toolNonExecutionKind;
const runtimeStages = {
  reasoning: "正在分析", assistant_message: "正在生成回复", proposed_plan: "正在制定计划",
  compaction: "正在整理上下文", handoff: "正在移交上下文",
};
const stateLabels = {
  pending: "等待模型启动", running: "等待模型上报活动", waiting: "等待运行反馈",
  completed: "本轮运行完成", failed: "本轮运行失败", interrupted: "本轮已中断", cancelled: "本轮已取消",
};

export function instant(value) {
  if (value == null) return null;
  const time = typeof value === "number" ? value : value instanceof Date ? value.getTime()
    : typeof value === "string" ? Date.parse(value) : value.epochMilliseconds;
  return Number.isFinite(time) ? time : null;
}

const unquote = token => (token || "").replace(/^(["'])([\s\S]*)\1$/u, "$2");
const setupCommands = /^(?:Set-Location|Push-Location|cd|chdir|Write-Output|echo)$/iu;
const shellActions = new Map([
  ["get-childitem","列出目录内容"], ["get-process","查看进程"], ["get-scheduledtask","查看计划任务"],
  ["get-scheduledtaskinfo","查看计划任务状态"], ["get-content","读取文件"], ["test-path","检查路径"],
]);

function invocationTitle(words, nested) {
  const call = words[0] === "&" ? words.slice(1) : words;
  if (/^[$@#]|^[A-Za-z_]\w*=/u.test(unquote(call[0]))) return "";
  const program = filename(unquote(call[0])).replace(/\.exe$/iu, "");
  const args = call.slice(1).map(unquote);
  if (/^(?:powershell|pwsh)$/iu.test(program)) {
    const file = args.findIndex(arg => /^-file$/iu.test(arg));
    if (file >= 0 && /\.ps1$/iu.test(args[file + 1])) return "运行 " + filename(args[file + 1]);
    const body = args.findIndex(arg => /^-(?:command|c)$/iu.test(arg));
    if (!nested && body >= 0) return shellTitle(unquote(call.slice(body + 2).join(" ")), true) || "运行 PowerShell 脚本";
    return "运行 PowerShell 脚本";
  }
  if (/^\.[\\/]/u.test(unquote(call[0])) && /\.(?:ps1|py|[cm]?js|sh)$/iu.test(program)) return "运行 " + program;
  if (!/^[\w.-]+$/u.test(program)) return "";
  const action = shellActions.get(program.toLowerCase());
  if (action) {
    if (/^get-content$/iu.test(program)) {
      const flag = args.findIndex(arg => /^-(?:LiteralPath|Path)$/iu.test(arg));
      const path = args[flag >= 0 ? flag + 1 : 0];
      if (path && !/^[-$(@]/u.test(path) && !/[*?]/u.test(path)) return "读取 " + filename(path);
    }
    return action;
  }
  if (/^(?:python[\d.]*|py|node|bun|bash|sh)$/iu.test(program)) {
    const options = [...args];
    while (options.length && /^(?:-u|-I|-B|-S|-3(?:\.\d+)?)$/u.test(options[0])) options.shift();
    if (options[0] === "-X") options.splice(0,2);
    if (options[0] === "-m" && /^[\w.]+$/u.test(options[1] || "")) return "运行 " + program + " -m " + options[1];
    const script = filename(options[0]);
    if (/\.(?:py|[cm]?js|ts|sh)$/iu.test(script)) return "运行 " + script;
  }
  if (/^(?:git|npm|pnpm|yarn|cargo)$/iu.test(program) && /^[a-z][\w-]*$/iu.test(args[0] || ""))
    return "运行 " + program + " " + args[0];
  return "运行 " + program;
}

// Read command heads for display only. Quoted arguments stay intact across statement boundaries.
function shellTitle(input, nested = false) {
  const tokens = input.slice(0,4096).match(/@'[\s\S]*?(?:\n'@|$)|@"[\s\S]*?(?:\n"@|$)|"(?:\x60[\s\S]?|\\[\s\S]?|[^"\x60\\])*(?:"|$)|'(?:''|[^'])*(?:'|$)|&&|\|\||[;|\n]|[^\s;|]+/gu) ?? [];
  let words = [], setup = "";
  for (const token of [...tokens, ";"]) {
    if (!/^(?:;|\||\n|&&|\|\|)$/u.test(token)) { words.push(token); continue; }
    if (words.length) {
      const title = invocationTitle(words, nested);
      if (title && !setupCommands.test(unquote(words[0]))) return title;
      if (title && !setup) setup = title;
      words = [];
    }
  }
  return setup;
}

function commandTitle(input, nativeTitle) {
  const name = firstLine(nativeTitle);
  const native = /^(?:(?:run|ran|running|executed?) (?:a |the )?command|command|执行命令|运行命令|命令)$/iu.test(name) ? "" : name;
  const command = typeof input === "string" ? input : input?.command;
  if (typeof command !== "string" || !command.trim()) return native || "执行终端命令";
  return shellTitle(command) || native || (/^\s*[$@]/u.test(command) ? "运行 PowerShell 脚本" : "执行终端命令");
}

function operation(item) {
  if (item.toolNonExecutionKind) return "";
  switch (item.type) {
    case "command_execution": return commandTitle(item.input, item.title);
    case "file_change": {
      const file = filename(item.fileName || item.changes?.[0]?.path);
      return file ? "修改 " + file : "修改文件";
    }
    case "file_search": return firstLine(item.pattern) ? "查找文件 · " + firstLine(item.pattern) : "查找文件";
    case "web_search": return "搜索网页";
    case "dynamic_tool": {
      const tool = firstLine(item.toolName);
      const input = item.input;
      const file = filename(input?.path ?? input?.Path ?? input?.file_path ?? input?.filePath ?? item.viewedImagePath);
      if (/^(?:read|read_file|view_file|view_image)$/iu.test(tool)) return file ? "读取 " + file : "读取文件";
      if (/^(?:write|edit|write_file|edit_file)$/iu.test(tool)) return file ? "修改 " + file : "修改文件";
      if (/(?:^|[.:/_])t3_thread_send$/iu.test(tool)) return "向线程发送消息";
      if (/(?:^|[.:/_])(?:wait_agent|t3_thread_wait)$/iu.test(tool)) return "等待子智能体";
      return firstLine(item.title) || (tool ? "调用 " + tool : "调用工具");
    }
    default: return "";
  }
}

// Use the same structured signals for the main thread and each child. A thread
// waiting on another agent does not require a human response.
function canRespond(requestId, records) {
  const record = requestId && records?.find(r => r.id === requestId);
  return !record || (record.status === "pending" && record.responseCapability?.type !== "not_resumable");
}

export function pendingAction(shell, started, records) {
  const request = shell?.pendingRuntimeRequest;
  if (request?.blocking === false || !canRespond(request?.id,records)) return;
  const since = instant(request?.createdAt ?? shell?.pendingUserInputAt);
  if (since != null && started != null && since < started) return;
  const kind = request?.kind;
  if (kind === "auth_refresh") return {kind:"auth", since};
  if (kind === "user_input" || shell?.hasPendingUserInput) return {kind:"input", since};
  if (shell?.hasPendingApprovals || ["command","file-read","file-change","mcp-elicitation","permission","dynamic_tool_call"].includes(kind))
    return {kind:"approval", subject:kind, since};
}

export function selectRunActivity(run, phase, items, shell, requests) {
  const concrete = item => Boolean(operation(item));
  const lastOperation = () => items.findLast(item => item.status === "completed" && concrete(item));
  if (phase === "completed") {
    const completed = lastOperation();
    if (completed) return {title:operation(completed), item:completed};
    const replied = items.some(item => item.type === "assistant_message" && item.status === "completed");
    return {title:replied ? "已生成回复" : stateLabels.completed};
  }
  if (phase !== "running" && phase !== "waiting") return {title:stateLabels[phase] || "等待运行状态"};

  const sameRun = run.id && (shell?.activeRunId ?? shell?.latestRunId) === run.id;
  const action = sameRun && pendingAction(shell, instant(run.requestedAt), requests);
  if (action) {
    const title = {approval:"等待审批", input:"等待用户输入", auth:"等待账号验证"}[action.kind];
    return {title, action};
  }
  const request = sameRun && shell.pendingRuntimeRequest;
  const openRequest = !request && items.findLast(item => {
    if (!["approval_request","user_input_request"].includes(item.type) ||
        item.toolNonExecutionKind || item.completedAt != null || item.questionAnswer != null ||
        (!executing(item) && item.status !== "pending")) return false;
    return canRespond(item.requestId,requests);
  });
  if (openRequest) {
    const approval = openRequest.type === "approval_request";
    return {title:approval ? "等待审批" : "等待用户输入", item:openRequest,
      action:{kind:approval ? "approval" : "input",subject:openRequest.requestKind,since:instant(openRequest.startedAt)}};
  }
  const tool = items.findLast(item => executing(item) && concrete(item));
  if (tool) return {title:operation(tool), item:tool, concrete:true};

  const plan = items.findLast(item => item.type === "todo_list" && !item.toolNonExecutionKind);
  const step = plan && ["running","in_progress","completed"].includes(plan.status) &&
    plan.steps?.find(entry => ["running","in_progress"].includes(entry.status));
  if (step && firstLine(step.text)) return {title:firstLine(step.text), concrete:true};

  const stage = items.findLast(item => executing(item) && Object.hasOwn(runtimeStages, item.type));
  if (stage) return {title:runtimeStages[stage.type], item:stage};
  const continuing = run.restartContinuationOfRunId || run.manualContinuationOfRunId || run.usageLimitContinuationOfRunId;
  const title = sameRun && shell.blockedOnThreadWait ? "等待子线程" :
    phase === "running" && continuing ? "已续跑，等待模型上报活动" : stateLabels[phase];
  const completed = lastOperation();
  return {title, previous:completed ? operation(completed) : ""};
}

export function backgroundWork(tasks, main, agents, items = []) {
  const rows = new Map();
  for (const task of tasks ?? []) {
    if (!task.taskId || rows.has(task.taskId)) continue;
    if (task.kind === "subagent" && agents.some(agent => ["running","pending","waiting"].includes(agent.phase) &&
      ((task.childThreadId && agent.local === task.childThreadId) || agent.agentId === task.taskId || agent.nativeId === task.taskId))) continue;
    if (main?.itemId && (task.itemId === main.itemId || task.taskId === main.itemId ||
      (main.nativeItemId && (task.nativeItemId === main.nativeItemId || task.taskId === main.nativeItemId)))) continue;
    const source = items.findLast(item => executing(item) && ((task.itemId && item.id === task.itemId) || item.id === task.taskId ||
      (item.nativeItemRef?.nativeId && [task.nativeItemId,task.taskId].includes(item.nativeItemRef.nativeId))));
    const fallback = {command:"执行后台命令", monitor:"后台监测", background_task:"后台任务"};
    const title = task.kind === "subagent" ? "子智能体" : (source && operation(source)) ||
      (task.command ? commandTitle(task.command) : firstLine(task.description)) || fallback[task.kind] || "后台任务";
    const agentSource = source?.type === "subagent" ? source : undefined;
    rows.set(task.taskId, {key:"background/" + task.taskId, kind:task.kind, title,
      local:task.kind === "subagent" ? task.childThreadId : null,
      providerId:task.providerInstanceId ?? task.modelSelection?.instanceId ?? (task.kind === "subagent" ? agentSource?.providerInstanceId : main?.providerId),
      driver:task.driver ?? agentSource?.driver, model:task.modelSelection?.model ?? task.model ?? agentSource?.model,
      phase:"running", started:instant(source?.startedAt), finished:null});
  }
  return [...rows.values()];
}
