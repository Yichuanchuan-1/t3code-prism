const phases = {
  preparing: "pending", starting: "pending", queued: "pending", pending: "pending",
  running: "running", in_progress: "running", waiting: "waiting", completed: "completed", failed: "failed",
  error: "failed", interrupted: "interrupted", rolled_back: "interrupted", cancelled: "cancelled",
};
const activeOrder = new Map([["waiting", 0], ["running", 1], ["pending", 2]]);

function instant(value) {
  if (value == null) return null;
  const time = typeof value === "number" ? value : value instanceof Date ? value.getTime()
    : typeof value === "string" ? Date.parse(value) : value.epochMilliseconds;
  return Number.isFinite(time) ? time : null;
}

function line(value) {
  return typeof value === "string" ? value.trim().split(/\r?\n/u, 1)[0].trim() : "";
}

function taskTitle(...candidates) {
  return candidates.map(line).find(title => title && !/^Delegated tasks?\s+(?:node:|task:|[\da-f]{8}-)/i.test(title)) || "";
}

function childState(summary, row) {
  const active = phases[summary.activityRunStatus];
  const phase = active ?? phases[summary.status];
  if (!phase) return;
  const started = instant(summary.activityRunStartedAt) ?? instant(summary.latestRunStartedAt);
  const requested = instant(summary.latestRunRequestedAt);
  const finished = instant(summary.latestRunCompletedAt);
  const live = activeOrder.has(phase);
  const stamp = live ? (requested ?? started) : finished;
  if (row && !live && row.finished != null && finished != null && finished < row.finished) return;
  // A newer run in a child chat can supersede its parent's last delegation record.
  if (row && phase !== row.phase) {
    if (live && !activeOrder.has(row.phase) && (!stamp || stamp <= (row.finished ?? row.updated ?? 0))) return;
    if (!live && (!finished || finished < Math.max(row.started ?? 0, row.updated ?? 0))) return;
    if (live && activeOrder.has(row.phase) && stamp && row.started && stamp < row.started) return;
  }
  const waitLabel = live && (summary.hasPendingApprovals ? "待审批" : summary.hasPendingUserInput ? "待输入" : "");
  const blocked = live && (waitLabel || summary.pendingRuntimeRequest?.blocking);
  return {phase: blocked ? "waiting" : phase, started, finished: live ? null : finished, stamp, waitLabel};
}

// normalized is T3's own subagent/workflow projection. The sidebar also carries newer
// runs in a child thread, and older threads sometimes only have a lineage record.
export function collectAgents({threadId, records, normalized, summaries, cleanTitle = value => value}) {
  const metadata = new Map(records.filter(r => r.threadId === threadId).map(r => [r.id, r]));
  const children = new Map();
  for (const child of summaries) if (!children.has(child.id)) children.set(child.id, child);
  const workflowParents = new Set(normalized.filter(r => r.kind === "workflow_agent").map(r => r.parentAgentId));
  const roster = new Map();
  const localTargets = new Set();
  function add(row) {
    if (!row.phase) return;
    const prior = roster.get(row.key);
    if (!prior || (row.updated ?? 0) > (prior.updated ?? 0) ||
      (row.updated === prior.updated && row.finished !== null && prior.finished === null)) roster.set(row.key, row);
  }
  for (const node of normalized) {
    const raw = metadata.get(node.parentAgentId ?? node.id);
    if (!raw) continue;
    if (node.kind === "workflow" && workflowParents.has(node.id)) {
      if (node.childThreadId) localTargets.add(node.childThreadId);
      continue;
    }
    const remote = node.kind === "workflow_agent" ? undefined : raw.remoteChild;
    const local = remote ? null : node.childThreadId ?? null;
    if (local) localTargets.add(local);
    const child = local ? children.get(local) : null;
    const row = {
      key: remote ? `remote/${remote.environmentId}/${remote.threadId}` : local ? `local/${local}` : `agent/${node.id}`,
      title: cleanTitle(taskTitle(node.title, child?.title, node.kind === "workflow_agent" ? node.progress : raw.prompt) || "子智能体"),
      model: (node.kind === "workflow_agent" ? line(node.model) : line(raw.executedModel)) || line(node.model) || line(raw.modelSelection?.model),
      progress: line(node.progress), local, remote, phase: phases[node.status], runId: raw.runId, agentId: raw.id,
      providerId: node.providerInstanceId ?? (node.kind === "workflow_agent" ? child?.providerInstanceId : null)
        ?? raw.providerInstanceId ?? child?.providerInstanceId,
      driver: node.driver ?? raw.driver, result: node.result ?? (node.kind === "workflow_agent" ? null : raw.result),
      started: instant(node.startedAt), finished: instant(node.completedAt), updated: instant(node.updatedAt),
    };
    const current = child && childState(child, row);
    if (current?.waitLabel) row.waitLabel = current.waitLabel;
    if (current && (current.phase !== row.phase || (current.started && current.started > (row.started ?? 0)) ||
        (current.finished && current.finished > (row.finished ?? 0)))) {
      if (current.started && current.started > (row.started ?? 0)) {
        row.progress = "";
        if (child.providerInstanceId) {
          row.providerId = child.providerInstanceId;
          row.driver = child.driver;
        }
      }
      row.phase = current.phase;
      row.started = current.started ?? row.started;
      row.finished = activeOrder.has(row.phase) ? null : current.finished ?? row.finished;
      row.updated = Math.max(current.stamp ?? 0, row.updated ?? 0);
    }
    add(row);
  }
  for (const child of children.values()) {
    if (localTargets.has(child.id) || child.lineage?.parentThreadId !== threadId ||
        child.lineage.relationshipToParent !== "subagent" || child.lineage.sideChat) continue;
    const current = childState(child);
    if (!current) continue;
    add({key: `local/${child.id}`, local: child.id, remote: undefined, title: cleanTitle(taskTitle(child.title) || "子智能体"),
      model: line(child.modelSelection?.model), providerId: child.providerInstanceId ?? child.modelSelection?.instanceId,
      progress: "", phase: current.phase, waitLabel:current.waitLabel,
      started: current.started, finished: current.finished, updated: current.stamp});
  }
  return [...roster.values()];
}

export const isActive = phase => activeOrder.has(phase);
export const recentWindow = 30 * 60 * 1000;

export function latestWork(projection, latest) {
  if (!projection) return null;
  const run = projection.runs.findLast(r => phases[r.status] === "running" || phases[r.status] === "waiting")
    ?? projection.runs.at(-1) ?? latest;
  if (!run) return null;
  const phase = phases[run.status];
  const root = !run.id && projection.nodes.findLast(n => n.kind === "root_turn" && n.runId == null);
  const items = run.id ? projection.turnItems.filter(i => i.runId === run.id) :
    root ? projection.turnItems.filter(i => i.runId == null && instant(i.startedAt) >= instant(root.startedAt) && root.startedAt != null) : [];
  const message = projection.messages.find(m => m.id === run.userMessageId);
  const prompt = items.find(i => i.type === "user_message" && (!run.userMessageId || i.messageId === run.userMessageId));
  const delivery = message?.delegatedCompletion;
  const notification = taskTitle(prompt?.text, message?.text) ? undefined :
    items.find(i => i.type === "notification" && i.source?.kind === "delegated_task");
  const originRun = delivery?.parentRunId && projection.runs.find(r => r.id === delivery.parentRunId);
  const originMessage = originRun && projection.messages.find(m => m.id === originRun.userMessageId);
  const tool = isActive(phase) && items.findLast(i => isActive(phases[i.status]) &&
    !["user_message", "assistant_message", "reasoning", "subagent", "checkpoint"].includes(i.type) && line(i.title));
  const title = taskTitle(tool?.title, delivery ? originMessage?.text : prompt?.text,
    delivery ? undefined : message?.text, projection.thread.title) || "当前对话";
  return {key: run.id ?? root?.id ?? projection.thread.id, runId: run.id, phase, title, activeTool: Boolean(tool),
    deliveredTasks: delivery?.taskIds ?? notification?.source.taskIds ?? [], parentRunId: delivery?.parentRunId,
    providerId: run.providerInstanceId ?? run.modelSelection?.instanceId ?? projection.thread.providerInstanceId,
    started: instant(run.startedAt), finished: instant(run.completedAt), requested: instant(run.requestedAt), items};
}

export function visibleWork(rows, main, now) {
  const active = rows.filter(row => isActive(row.phase)).sort((a,b) =>
    Number(Boolean(b.waitLabel)) - Number(Boolean(a.waitLabel)) || (a.started ?? Infinity) - (b.started ?? Infinity) ||
    a.key.localeCompare(b.key));
  if (main && isActive(main.phase) && (!active.length || main.activeTool)) active.unshift(main);
  const settled = main?.phase === "completed";
  const recentChild = rows.filter(row => row.phase === "completed" && row.finished != null &&
    row.finished <= now && (now - row.finished < recentWindow || (settled &&
      (row.runId === main.runId || (main.parentRunId && row.runId === main.parentRunId) || main.deliveredTasks?.includes(row.agentId)))))
    .sort((a,b) => b.finished - a.finished || a.key.localeCompare(b.key))[0];
  const recent = recentChild ?? (settled && main.finished != null && main.finished <= now ? main : undefined);
  const stopped = main && ["failed", "interrupted", "cancelled"].includes(main.phase) ? main : undefined;
  return {active, recent, stopped};
}

export function duration(row, now) {
  const end = isActive(row.phase) ? now : row.finished;
  if (row.started == null || end == null || end < row.started) return "";
  const total = Math.floor((end - row.started) / 1000);
  if (total < 60) return total + " 秒";
  const minutes = Math.floor(total / 60);
  return minutes < 60 ? minutes + " 分 " + total % 60 + " 秒" : Math.floor(minutes / 60) + " 时 " + minutes % 60 + " 分";
}

// Result links and message attachments are intentional handoffs. Edits are a fallback
// only where the provider explicitly recorded a successful write in this same run.
export function collectResults(main, messages, child, parseLinks, resolveFile) {
  if (!main || main.phase !== "completed") return [];
  const result = new Map();
  function add(file) {
    if (!file) return;
    const k = file.attachment ? "attachment/" + file.attachment.id :
      (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(file.path) ? file.path.replaceAll("\\","/").toLowerCase() : file.path);
    if (!result.has(k)) result.set(k, file);
  }
  const replies = messages.filter(m => m.role === "assistant" && !m.streaming && (main.runId ? m.runId === main.runId :
    main.items.some(i => i.type === "assistant_message" && i.messageId === m.id)));
  const turns = main.items.filter(i => i.type === "assistant_message" && i.phase !== "commentary");
  const final = turns.findLast(i => i.phase === "final_answer") ?? turns.at(-1);
  const message = final ? replies.find(m => m.id === final.messageId) : replies.at(-1);
  for (const file of message?.attachments ?? []) {
    if (file.id && file.name) add({name: file.name, attachment: file});
  }
  const body = message?.text || final?.text;
  if (body) for (const file of parseLinks(body)) add(file);
  if (child?.result && !child.remote && ((main.runId && child.runId === main.runId) || main.deliveredTasks?.includes(child.agentId)))
    for (const file of parseLinks(child.result, child.local)) add(file);
  if (result.size) return [...result.values()];
  for (const item of main.items) {
    if (item.type !== "file_change" || item.status !== "completed" || item.toolNonExecutionKind) continue;
    // A typed change identifies the operation. Older untyped diffs can include deletions.
    for (const change of item.changes ?? []) {
      if (/^(create|created|add|added|edit|modify|modified|update|updated|write|rename|move)$/i.test(change.operation))
        add(resolveFile(change.path));
    }
    if (!item.changes?.length && item.fileName && (item.additions > 0 || item.newStr?.length > 0))
      add(resolveFile(item.fileName));
  }
  return [...result.values()];
}

