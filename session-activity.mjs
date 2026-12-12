import {instant, pendingAction, selectRunActivity} from "./session-work.mjs";

const phases = {
  preparing: "pending", starting: "pending", queued: "pending", pending: "pending",
  running: "running", in_progress: "running", waiting: "waiting", blocked: "waiting", completed: "completed", failed: "failed",
  error: "failed", interrupted: "interrupted", rolled_back: "interrupted", cancelled: "cancelled",
};
const activeOrder = new Map([["waiting", 0], ["running", 1], ["pending", 2]]);

function line(value) {
  return typeof value === "string" ? value.trim().split(/\r?\n/u, 1)[0].trim() : "";
}

function assignedTitle(value) {
  const title = line(value);
  if (/^Delegated tasks?\s+(?:node:|task:|[\da-f]{8}-)/i.test(title) ||
    /^Continue where you left off\.(?:$|\s+Your last turn was cut short\b)/i.test(title)) return "";
  return title;
}

function agentPhase(status, finished) {
  // Antigravity's native agents return to idle when they hand back a finished task.
  return status === "idle" && finished != null ? "completed" : phases[status];
}

export function agentModelName(row, provider) {
  const model = line(row.model);
  if (!model) return provider?.displayName || ({codex:"Codex", antigravity:"Antigravity"}[row.driver]) || "";
  const catalog = provider?.models?.find(entry => entry.slug === model)?.name;
  const slug = model.split("/").at(-1);
  const family = /^(gpt|gemini)(?=[\s._-]|$)/iu.exec(slug)?.[1].toLowerCase();
  if (!family) return catalog || model;
  const label = family === "gpt" ? "GPT" : "Gemini";
  if (catalog) return catalog.toLowerCase().includes(family) ? catalog : label + " · " + catalog;
  const rest = slug.slice(family.length).replace(/^[-_ ]+/u, "").split(/[-_ ]+/u).filter(Boolean);
  const version = family === "gpt" && /^\d/u.test(rest[0] ?? "") ? "-" + rest.shift() : "";
  return [label + version, ...rest.map(word => word[0].toUpperCase() + word.slice(1))].join(" ");
}

function childState(summary, row) {
  const finished = instant(summary.latestRunCompletedAt);
  const active = phases[summary.activityRunStatus];
  const phase = active ?? agentPhase(summary.status, finished);
  if (!phase) return;
  const started = instant(summary.activityRunStartedAt) ?? instant(summary.latestRunStartedAt);
  const requested = instant(summary.latestRunRequestedAt);
  const live = activeOrder.has(phase);
  const stamp = live ? (started ?? requested) : finished;
  if (row && !live && row.finished != null && finished != null && finished < row.finished) return;
  // A newer run in a child chat can supersede its parent's last delegation record.
  if (row && live && stamp && row.started && stamp < row.started) return;
  if (row && phase !== row.phase) {
    if (live && !activeOrder.has(row.phase) && (!stamp || stamp <= (row.finished ?? row.updated ?? 0))) return;
    if (!live && (!finished || finished < Math.max(row.started ?? 0, row.updated ?? 0))) return;
  }
  const action = live ? pendingAction(summary, started ?? requested) : undefined;
  const blocked = live && (action || summary.blockedOnThreadWait || summary.pendingRuntimeRequest?.blocking);
  return {phase: blocked ? "waiting" : phase, started, finished: live ? null : finished, stamp, action,
    waitLabel:live && !action && summary.blockedOnThreadWait ? "等待子线程" : "",
    stopRequested:summary.latestRunStopRequested || summary.status === "rolled_back", errorClass:summary.lastErrorClass};
}

// normalized is T3's own subagent/workflow projection. The sidebar also carries newer
// runs in a child thread, and older threads sometimes only have a lineage record.
export function collectAgents({threadId, records, normalized, summaries, turnItems = [], cleanTitle = value => value}) {
  const metadata = new Map(records.filter(r => r.threadId === threadId).map(r => [r.id, r]));
  // A projected subagent item can arrive before its delegation record.
  const itemAgents = new Map();
  for (const item of turnItems) {
    if (item.type !== "subagent" || item.toolNonExecutionKind || (item.threadId && item.threadId !== threadId)) continue;
    const id = item.subagentId ?? item.id;
    if (!id || metadata.has(id)) continue;
    const previous = itemAgents.get(id);
    if (!previous || (instant(item.updatedAt) ?? 0) >= (instant(previous.updatedAt) ?? 0))
      itemAgents.set(id, {...item, id, kind:"subagent"});
  }
  for (const [id, item] of itemAgents) metadata.set(id, item);
  const children = new Map();
  for (const child of summaries) if (!children.has(child.id)) children.set(child.id, child);
  const workflowParents = new Set(normalized.filter(r => r.kind === "workflow_agent").map(r => r.parentAgentId));
  const roster = new Map();
  const completed = new Map();
  const localTargets = new Set();
  function rememberCompletion(row) {
    if (row?.phase === "completed" && row.finished != null && row.finished > (completed.get(row.key)?.finished ?? -Infinity))
      completed.set(row.key, {...row});
  }
  function add(row) {
    if (!row.phase && !children.has(row.local)) return;
    const prior = roster.get(row.key);
    const order = row.started ?? row.updated ?? 0;
    const priorOrder = prior?.started ?? prior?.updated ?? 0;
    if (!prior || order > priorOrder || (order === priorOrder && (row.updated ?? 0) >= (prior.updated ?? 0))) {
      rememberCompletion(prior);
      roster.set(row.key, row);
    } else rememberCompletion(row);
  }
  for (const node of [...normalized, ...itemAgents.values()]) {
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
    const childProvider = child?.providerInstanceId ?? child?.modelSelection?.instanceId;
    const member = node.kind === "workflow_agent";
    const finished = instant(node.completedAt);
    const providerId = member ? childProvider ?? node.providerInstanceId :
      raw.providerInstanceId ?? raw.modelSelection?.instanceId ?? node.providerInstanceId ?? childProvider;
    const childModel = (!providerId || childProvider === providerId) &&
      (finished == null || (instant(child?.latestRunRequestedAt) ?? 0) <= finished) ? line(child?.modelSelection?.model) : "";
    const row = {
      key: remote ? `remote/${remote.environmentId}/${remote.threadId}` : local ? `local/${local}` : `agent/${node.id}`,
      title: cleanTitle(assignedTitle(node.kind === "workflow_agent" ? node.title : raw.title) || "子智能体"),
      model: (member ? line(node.model) : line(raw.executedModel) || line(raw.modelSelection?.model) || line(node.model))
        || childModel,
      progress: node.kind === "workflow_agent" ? "" : line(raw.progress),
      local, remote, phase: agentPhase(node.status, finished), runId: raw.runId, agentId: raw.id, nativeId: raw.nativeTaskRef?.nativeId,
      providerId, driver: member ? child?.driver ?? node.driver : raw.driver ?? node.driver,
      result: node.result ?? (member ? null : raw.result), stopRequested:raw.status === "rolled_back",
      started: instant(node.startedAt), finished, updated: instant(node.updatedAt),
    };
    add(row);
  }
  // Pick the latest delegation to a reused chat before applying its shared sidebar timestamps.
  for (const row of roster.values()) {
    const child = row.local && children.get(row.local);
    const current = child && childState(child, row);
    if (current && (current.phase !== row.phase || (current.started && current.started > (row.started ?? 0)) ||
        (current.finished && current.finished > (row.finished ?? 0)))) {
      if (current.started && current.started > (row.started ?? 0)) {
        if (row.finished != null && current.started > row.finished) {
          rememberCompletion(row);
          row.progress = "";
          row.title = "子智能体";
          row.model = line(child.modelSelection?.model);
          row.runId = null;
          row.agentId = null;
          row.stopRequested = false;
          row.result = null;
        }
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
    if (current) {
      row.childRunId = (activeOrder.has(current.phase) ? child.activeRunId : child.latestRunId) ?? null;
      row.action = current.action;
      row.stopRequested = current.stopRequested || row.stopRequested;
      row.errorClass = current.errorClass;
    }
    if (current?.waitLabel) row.waitLabel = current.waitLabel;
  }
  const byParent = new Map();
  for (const child of children.values()) {
    const lineage = child.lineage;
    if (lineage?.relationshipToParent !== "subagent" || lineage.sideChat) continue;
    if (!byParent.has(lineage.parentThreadId)) byParent.set(lineage.parentThreadId, []);
    byParent.get(lineage.parentThreadId).push(child.id);
  }
  const family = new Set([threadId, ...localTargets]);
  for (const id of family) for (const childId of byParent.get(id) ?? []) family.add(childId);
  for (const id of family) {
    if (id === threadId || localTargets.has(id)) continue;
    const child = children.get(id);
    const current = childState(child);
    if (!current) continue;
    add({key: `local/${child.id}`, local: child.id, remote: undefined, title: "子智能体",
      childRunId: activeOrder.has(current.phase) ? child.activeRunId : child.latestRunId,
      model: line(child.modelSelection?.model), driver:child.driver, providerId: child.providerInstanceId ?? child.modelSelection?.instanceId,
      progress: "", phase: current.phase, waitLabel:current.waitLabel, action:current.action,
      stopRequested:current.stopRequested, errorClass:current.errorClass,
      started: current.started, finished: current.finished, updated: current.stamp});
  }
  const rows = [];
  for (const row of roster.values()) {
    if (row.phase === "completed") rememberCompletion(row);
    else if (row.phase) rows.push(row);
  }
  for (const row of completed.values()) rows.push({...row, key:"completed/" + row.key});
  return rows;
}

export const isActive = phase => activeOrder.has(phase);

export function latestWork(projection, latest, shell) {
  if (!projection) return null;
  const run = projection.runs.findLast(r => phases[r.status] === "running" || phases[r.status] === "waiting")
    ?? projection.runs.at(-1) ?? latest;
  if (!run) return null;
  const reported = phases[run.status];
  const currentShell = run.id && (shell?.activeRunId ?? shell?.latestRunId) === run.id ? shell : null;
  const blocked = currentShell && (currentShell.blockedOnThreadWait || currentShell.pendingRuntimeRequest?.blocking);
  const phase = blocked && isActive(reported) ? "waiting" : reported;
  const root = !run.id && projection.nodes.findLast(n => n.kind === "root_turn" && n.runId == null);
  const items = run.id ? projection.turnItems.filter(i => i.runId === run.id) :
    root ? projection.turnItems.filter(i => i.runId == null && instant(i.startedAt) >= instant(root.startedAt) && root.startedAt != null) : [];
  const message = run.userMessageId && projection.messages?.find(m => m.id === run.userMessageId);
  const delivery = message?.delegatedCompletion;
  const notification = items.find(i => i.type === "notification" && i.source?.kind === "delegated_task");
  const activity = selectRunActivity(run, phase, items, shell, projection.runtimeRequests);
  const item = activity.item;
  const providerId = run.providerInstanceId ?? run.modelSelection?.instanceId ?? projection.thread.providerInstanceId;
  const selected = projection.thread.modelSelection;
  return {key: run.id ?? root?.id ?? projection.thread.id, runId: run.id, phase:activity.action ? "waiting" : phase, title:activity.title,
    action:activity.action, stopRequested:currentShell?.latestRunStopRequested || run.status === "rolled_back",
    errorClass:currentShell?.lastErrorClass ?? items.findLast(i => i.type === "error")?.failure?.class,
    previous:activity.previous, activeTool:Boolean(activity.concrete), itemId:item?.id, nativeItemId:item?.nativeItemRef?.nativeId,
    activityStarted:instant(item?.startedAt), activityFinished:instant(item?.completedAt),
    deliveredTasks: delivery?.taskIds ?? notification?.source.taskIds ?? [], parentRunId: delivery?.parentRunId,
    providerId, driver:run.driver ?? run.nativeTurnRef?.driver,
    waitLabel: isActive(phase) && !activity.action && currentShell?.blockedOnThreadWait ? "等待子线程" : undefined,
    model: line(run.executedModel) || line(run.modelSelection?.model) || (selected?.instanceId === providerId ? line(selected?.model) : ""),
    started: instant(run.workStartedAt) ?? instant(run.startedAt), finished: instant(run.completedAt), requested: instant(run.requestedAt), items};
}

function needsAttention(row, main) {
  if (row.stopRequested) return false;
  if (isActive(row.phase)) return Boolean(row.action);
  if (row.phase !== "failed" && row.phase !== "interrupted") return false;
  if (row === main) return true;
  // Historical failures must not follow a conversation into subsequent turns.
  if (row.agentId && main?.deliveredTasks?.includes(row.agentId)) return true;
  if (row.runId) return row.runId === main?.runId;
  const start = main?.requested ?? main?.started;
  return start != null && row.started != null && row.started >= start;
}

export function visibleWork(rows, main, now) {
  const attention = (main ? [main,...rows] : rows).filter(row => needsAttention(row,main));
  attention.sort((a,b) => Number(!!b.action) - Number(!!a.action) ||
    (a.action ? (a.action.since ?? a.started ?? Infinity) - (b.action.since ?? b.started ?? Infinity)
      : (b.finished ?? 0) - (a.finished ?? 0)));
  const pinned = new Set(attention);
  const active = rows.filter(row => isActive(row.phase) && !pinned.has(row)).sort((a,b) =>
    Number(Boolean(b.waitLabel)) - Number(Boolean(a.waitLabel)) || (a.started ?? Infinity) - (b.started ?? Infinity) ||
    a.key.localeCompare(b.key));
  if (main && isActive(main.phase) && !pinned.has(main)) active.unshift(main);
  const settled = main?.phase === "completed";
  const history = rows.filter(row => row.phase === "completed" && row.finished != null && row.finished <= now)
    .sort((a,b) => b.finished - a.finished || a.key.localeCompare(b.key));
  const recent = history[0] ?? (settled && main.finished != null && main.finished <= now ? main : undefined);
  const stopped = main && !pinned.has(main) && ["failed", "interrupted", "cancelled"].includes(main.phase) ? main : undefined;
  return {attention, active, history, recent, stopped};
}

export function duration(row, now) {
  const timedItem = row.activityStarted != null && (isActive(row.phase) || row.activityFinished != null);
  const start = timedItem ? row.activityStarted : row.started;
  const end = isActive(row.phase) ? now : timedItem ? row.activityFinished : row.finished;
  if (start == null || end == null || end < start) return "";
  const total = Math.floor((end - start) / 1000);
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

