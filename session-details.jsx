import {agentModelName, collectAgents, collectResults, duration, isActive, latestWork, visibleWork} from "./session-activity.mjs";
import {backgroundWork} from "./session-work.mjs";

const none = Object.freeze([]);
const labels = {pending:"排队中", running:"运行中", waiting:"等待中", completed:"已完成", failed:"失败", cancelled:"已取消", interrupted:"已中断"};

function Sign({kind}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "file" ? <><path d="M14 2.8H6.5A1.5 1.5 0 0 0 5 4.3v15.4a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M8.8 12.3h6.4M8.8 15.8h4.5"/></> :
    kind === "copy" ? <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/></> :
    kind === "copied" ? <path d="m4.5 12.5 5 5 10-11"/> :
    kind === "back" ? <path d="m14.5 6-6 6 6 6"/> :
    <g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="19" cy="12" r="1.65"/></g>}
  </svg>;
}

const clockReaders = new Set();
let timerId;
let clockTime = Date.now();
function watchClock(reader) {
  clockReaders.add(reader);
  if (clockReaders.size === 1) {
    clockTime = Date.now();
    timerId = setInterval(() => {
      clockTime = Date.now();
      for (const update of clockReaders) update();
    }, 1000);
  }
  return () => {
    clockReaders.delete(reader);
    if (!clockReaders.size) clearInterval(timerId);
  };
}
const readClock = () => clockTime;
const still = () => 0;
const noTick = () => () => {};
const finishTime = new Intl.DateTimeFormat(undefined, {dateStyle:"medium",timeStyle:"short"});
function Timer({row}) {
  const live = isActive(row.phase) && (row.activityStarted ?? row.started) != null;
  const now = Z.useSyncExternalStore(live ? watchClock : noTick, live ? readClock : still, still);
  const time = duration(row, now);
  const fallback = row.phase === "pending" ? labels.pending : "";
  const scope = row.waitingForUser ? "已等待 " : row.activityStarted != null ? "操作耗时 " : row.runId && row.items ? "本轮耗时 " : "任务耗时 ";
  const info = [time && scope + time, row.phase === "completed" && row.finished != null && "完成于 " + finishTime.format(row.finished)].filter(Boolean);
  return <span className="t3s-time" title={info.join("\n") || undefined}>{time || fallback}</span>;
}

const requestTitles = {command:"执行命令", "file-read":"读取文件", "file-change":"修改文件",
  permission:"授予权限", "mcp-elicitation":"确认工具请求", dynamic_tool_call:"调用工具"};
const problemTitles = {usage_limit:"额度受限", provider_error:"服务提供方报错", transport_error:"连接异常",
  permission_error:"权限不足", validation_error:"请求校验失败"};

function TaskRow({row, threadRef, providers, displayTitle = row.title, subtitle, roleLabel, isSubagent = false, review}) {
  const navigate = Zo();
  const bind = $b();
  const remote = uw(threadRef, row.remote, row.title);
  const choices = providers.get(row.remote?.environmentId ?? threadRef.environmentId) ?? none;
  const provider = choices.find(p => p.instanceId === row.providerId);
  const entries = Z.useMemo(() => kn(choices), [choices]);
  const matches = !provider && !row.driver && row.model ? choices.filter(p => p.models?.some(m => m.slug === row.model)) : none;
  const driver = provider?.driver ?? row.driver ?? (matches.length && matches.every(p => p.driver === matches[0].driver) ? matches[0].driver : undefined);
  const badge = Z.createElement(pU, {driver, provider, providerEntries: entries, status: row.phase});
  const attention = review && ({approval:"待审批",input:"待输入",auth:"待验证"}[row.action?.kind] ||
    (row.phase === "failed" ? "运行失败" : "已中断"));
  const state = attention || row.waitLabel || labels[row.phase] || "";
  const status = state !== displayTitle && state !== subtitle ? state : "";
  const concise = attention || row.waitLabel;
  const details = [roleLabel && agentModelName(row, provider), roleLabel, !attention && row.waitLabel && status, !concise && subtitle].filter(Boolean).join(" · ");
  const parts = [attention, displayTitle, details, concise && subtitle, !attention && !row.waitLabel && status].filter(Boolean);
  const accessible = parts.join(" · ");
  const info = [...parts, review && (remote || row.local ? "打开子线程" : "查看原线程")].filter(Boolean).join("\n");
  const content = <>{badge}<span className="t3s-task-text"><span className="t3s-name">{displayTitle}</span>
    {details && <span className="t3s-subtitle">{details}</span>}</span>
    {attention ? <span className="t3s-review-meta">
      <span className="t3s-state" data-state={row.action?.kind || row.phase}>{attention}</span>
      {row.action?.since != null && <span className="t3s-elapsed">已等 <Timer row={{phase:"waiting",started:row.action.since,waitingForUser:true}}/></span>}
    </span> : <Timer row={row}/>}</>;
  const props = {className:isSubagent ? "t3s-row t3s-agent-row" : "t3s-row", title:info, "data-phase":row.phase, "data-provider":driver ?? "", "aria-label":accessible};
  if (!remote && !row.local) return review
    ? <button type="button" {...props} onClick={review}>{content}</button>
    : <div {...props}>{content}</div>;
  const open = remote ? remote.open : intent => Cp({
    threadRef: Ur(threadRef.environmentId, row.local), panelRef: threadRef, intent,
    navigate: target => void navigate({to:"/$environmentId/$threadId", params:nm(target)}),
  });
  const handlers = remote ? bind(open, {panel:remote.mode === "linked"}) : bind(open);
  return <button type="button" {...props} {...handlers}>{content}</button>;
}

function Attention({rows, main, currentRole, threadRef, providers, more, openOriginal}) {
  return <section className="t3s-attention">
    <Heading tools={more}>需要处理<span className="t3s-count">{rows.length}</span></Heading>
    <div className="t3s-list">{rows.map(row => {
      const child = row !== main;
      const action = row.action;
      const reason = action ? requestTitles[action.subject] || {input:"回答问题",auth:"完成账号验证",approval:"确认操作"}[action.kind]
        : problemTitles[row.errorClass];
      const assigned = child && row.title !== "子智能体";
      const role = child ? row.local || row.remote ? "子线程" : "子智能体" : currentRole;
      return <TaskRow key={row.key} row={row} threadRef={threadRef} providers={providers}
        displayTitle={assigned ? row.title : reason || row.title} roleLabel={role} isSubagent={child}
        subtitle={assigned ? reason : undefined} review={openOriginal}/>;
    })}</div>
  </section>;
}

function AgentRow({row, threadRef, providers}) {
  const unnamed = row.title === "子智能体";
  const inspect = row.local && (isActive(row.phase) || unnamed || !row.model);
  const childRef = Z.useMemo(() => inspect ? Ur(threadRef.environmentId, row.local) : null, [inspect, threadRef.environmentId, row.local]);
  const projection = gs(childRef)?.projection;
  const child = Z.useMemo(() => childRef && projection?.thread.id === row.local ? latestWork(projection, Rt(projection)) : null,
    [childRef, projection, row.local]);
  const matches = child && (!row.childRunId || row.childRunId === child.runId) &&
    (isActive(row.phase) ? isActive(child.phase) && Math.max(child.requested ?? 0, child.started ?? 0) >= (row.started ?? 0) :
      row.phase === child.phase && child.started != null && child.finished != null && child.started <= row.finished && child.finished >= row.started);
  const progress = isActive(row.phase) ? row.progress : "";
  const activity = matches && (child.activeTool || child.itemId) ? child.title : progress || (matches ? child.title : "");
  const title = unnamed && activity ? activity : row.title;
  const selection = matches ? child : !child && projection?.thread.id === row.local ? projection.thread.modelSelection : null;
  const source = selection?.providerId ?? selection?.instanceId;
  const sameProvider = !row.providerId || row.providerId === source;
  const resolved = sameProvider && selection ? {...row, providerId:row.providerId ?? source,
    model:row.model || selection.model, driver:row.driver ?? selection.driver} : row;
  return <TaskRow isSubagent row={resolved} threadRef={threadRef} providers={providers} displayTitle={title}
    roleLabel={row.local || row.remote ? "子线程" : "子智能体"} subtitle={activity && activity !== title ? activity : undefined}/>;
}

function CompletedAgents({rows, threadRef, providers, more}) {
  const [expanded,setExpanded] = Z.useState(false);
  const listId = Z.useId();
  const allThreads = rows.every(row => row.local || row.remote);
  return <section><Heading tools={more}>已完成的智能体</Heading>
    <div id={listId} className="t3s-list">{(expanded ? rows : rows.slice(0,1)).map(row =>
      <AgentRow key={row.key} row={row} threadRef={threadRef} providers={providers}/>)}</div>
    {rows.length > 1 && <button type="button" className="t3s-expand" aria-expanded={expanded} aria-controls={listId}
      onClick={() => setExpanded(value => !value)}>{expanded ? "收起历史" : "查看全部 " + rows.length + (allThreads ? " 个线程" : " 项")}</button>}
  </section>;
}

function CopyPath({path,label}) {
  const [state,setState] = Z.useState("");
  Z.useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(""),state === "copied" ? 1800 : 5000);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(path);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  const message = state === "copied" ? "路径已复制" : state === "failed" ? "复制失败，可手动复制下方路径" : "";
  return <>
    <button className="t3s-copy" type="button" title={message || label} aria-label={label}
      data-copied={state === "copied" || undefined} onClick={copy}>
      <Sign kind={state === "copied" ? "copied" : "copy"}/>
    </button>
    <span role="status" className={state === "failed" ? "t3s-copy-error" : "t3s-copy-status"}>{message}
      {state === "failed" && <span dir="ltr">{path}</span>}</span>
  </>;
}

function ResultRows({files, threadRef}) {
  const [expanded, setExpanded] = Z.useState(false);
  const visible = expanded ? files : files.slice(0,3);
  return <><div className="t3s-list">{visible.map(f => {
    const open = () => {
      const store = mm.getState();
      if (f.attachment) store.openAttachment(threadRef, f.attachment);
      else store.openFile(threadRef, f.path, f.line);
    };
    return <div className="t3s-file-actions" key={f.path || f.attachment.id}>
      <button className="t3s-row t3s-file" type="button" title={f.path || f.name}
        onClick={open}><Sign kind="file"/><span className="t3s-name">{f.name}</span></button>
      {f.path && <CopyPath path={f.path} label={"复制 " + f.name + " 路径"}/>}
    </div>;
  })}</div>
  {files.length > 3 && <button className="t3s-expand" type="button" onClick={() => setExpanded(v => !v)} aria-expanded={expanded}>
    {expanded ? "收起" : "查看全部 " + files.length + " 个文件"}</button>}</>;
}

function Heading({children, tools}) {
  return <div className="t3s-heading"><h3>{children}</h3>{tools}</div>;
}

function ProjectHeader({name, root, more}) {
  return <header className="t3s-project" aria-label="当前项目">
    <Vx className="t3s-folder-icon" aria-hidden="true"/>
    <h2 className="t3s-project-name" title={name} dir="auto">{name || "项目根目录"}</h2>
    {more}
    {root && <div className="t3s-root-actions">
      <p className="t3s-project-path" aria-label={"项目根目录 " + root} title={root} dir="ltr">{root.split(/(?<=[\\/])/u).map((part,i) =>
        <Z.Fragment key={i}>{i > 0 && <wbr/>}{part}</Z.Fragment>)}</p>
      <CopyPath key={root} path={root} label="复制项目根目录"/>
    </div>}
  </header>;
}

function Summary({host, cwd, more}) {
  const ref = Z.useMemo(() => Ur(host.environmentId, host.threadId), [host.environmentId, host.threadId]);
  const sourceRef = host.isServerThread ? ref : null;
  const syncStatus = As(sourceRef);
  const syncError = xs(sourceRef);
  const navigate = Zo();
  const projection = gs(sourceRef)?.projection;
  const current = projection?.thread.id === host.threadId ? projection : null;
  const related = bs(ref);
  const environments = Z.useMemo(() => [host.environmentId], [host.environmentId]);
  const archived = _u(environments).snapshots.find(item => item.environmentId === host.environmentId)?.snapshot.threads;
  const providers = av();
  const projects = Os();
  const raw = current?.subagents ?? none;
  const items = current?.turnItems ?? none;
  const normalized = Z.useMemo(() => br(raw), [raw]);
  const rows = Z.useMemo(() => collectAgents({threadId: host.threadId, records: raw,
    normalized, turnItems:items, summaries:[...related, ...(archived ?? none)], cleanTitle:xt}), [host.threadId,raw,normalized,items,related,archived]);
  const shell = related.find(thread => thread.id === host.threadId) ?? archived?.find(thread => thread.id === host.threadId);
  const main = Z.useMemo(() => current ? latestWork(current, Rt(current), shell) : null, [current, shell]);
  const background = Z.useMemo(() => backgroundWork(shell?.pendingBackgroundTasks, main, rows, current?.turnItems),
    [shell?.pendingBackgroundTasks, main, rows, current?.turnItems]);
  const {attention,active,history,recent,stopped} = visibleWork(rows,main,Date.now());
  const childThread = recent?.local && (related.find(t => t.id === recent.local) ?? archived?.find(t => t.id === recent.local));
  const cwdOfChild = childThread && (childThread.worktreePath ||
    projects.find(p => p.environmentId === host.environmentId && p.id === childThread.projectId)?.workspaceRoot);
  const files = Z.useMemo(() => collectResults(main, current?.messages ?? none, recent,
    (body,childId) => {
      const base = childId ? cwdOfChild : cwd;
      const links = t3PrismResultLinks(body, base || undefined);
      return base ? links : links.filter(f => /^(?:[a-z]:[\\/]|[\\/])/i.test(f.path));
    }, path => t3PrismResultFile(path,cwd)),
    [main, current?.messages, recent, cwd, cwdOfChild]);
  const workingAgents = active.concat(background.filter(r => r.kind === "subagent" &&
    !attention.some(a => (r.local && r.local === a.local) || (a.agentId && r.key === "background/" + a.agentId))));
  const processes = background.filter(r => r.kind !== "subagent");
  const currentIsChild = current?.thread.lineage?.relationshipToParent === "subagent";
  const currentRole = currentIsChild ? "当前子线程" : "主线程";
  const row = r => <TaskRow key={r.key} row={r} threadRef={ref} providers={providers} isSubagent={r === main && currentIsChild} roleLabel={r === main ? currentRole : undefined}
    subtitle={r.previous ? "上一步 · " + r.previous : undefined}/>;
  const working = attention.length > 0 || workingAgents.length > 0 || processes.length > 0;
  const openOriginal = async () => {
    if (decodeURIComponent(location.pathname) !== "/" + ref.environmentId + "/" + ref.threadId)
      await navigate({to:"/$environmentId/$threadId",params:nm(ref)});
    Cf(); // T3's "return to content" action also works when this route is already open.
  };
  const originalLink = <button type="button" className="t3s-expand" onClick={openOriginal}>查看原线程</button>;
  if (sourceRef && syncStatus === "deleted") return <section><Heading tools={more}>会话详情</Heading><p className="t3s-empty">原线程已移除。</p></section>;
  if (sourceRef && syncStatus !== "live" && (current || working || syncError)) {
    return <section><Heading tools={more}>原线程状态待确认</Heading>
      <p className="t3s-empty">{syncError ? "尚未收到原线程的最新进度。" : "正在同步原线程的任务和产物。"}</p>{originalLink}</section>;
  }
  if (!working && !files.length && !recent && !stopped) {
    const empty = !host.isServerThread ? "开始对话后，可在这里查看任务进展。" :
      !current ? "正在读取会话…" : main?.phase === "completed" ? "本轮已完成，回复见对话。" : "暂无进行中的任务。";
    return <section><Heading tools={more}>会话详情</Heading><p className="t3s-empty">{empty}</p></section>;
  }
  const results = files.length > 0 && <section><Heading tools={!working && more}>本轮产物</Heading>
    <ResultRows key={main.key} files={files} threadRef={ref}/></section>;
  return <>
    {attention.length > 0 && <Attention rows={attention} main={main} currentRole={currentRole}
      threadRef={ref} providers={providers} more={more} openOriginal={openOriginal}/>}
    {workingAgents.length > 0 && <section><Heading tools={!attention.length && more}>进行中的智能体
      {workingAgents.length > 1 && <span className="t3s-count">{workingAgents.length}</span>}</Heading>
      <div className="t3s-list">{workingAgents.map(r => r === main ? row(r) :
        <AgentRow key={r.key} row={r} threadRef={ref} providers={providers}/>)}</div></section>}
    {processes.length > 0 && <section><Heading tools={!attention.length && !workingAgents.length && more}>后台任务</Heading>
      <div className="t3s-list">{processes.map(row)}</div></section>}
    {!working && results}
    {history.length > 0 && <CompletedAgents rows={history} threadRef={ref} providers={providers} more={!working && !files.length && more}/>}
    {recent && recent === main && <section><Heading tools={!working && !files.length && more}>本轮已完成</Heading>{row(recent)}</section>}
    {working && results}
    {stopped && <section><Heading tools={!working && !files.length && !recent && more}>{labels[stopped.phase]}</Heading>{row(stopped)}
      {stopped.phase === "interrupted" && originalLink}</section>}
  </>;
}

class NativeFallback extends Z.Component {
  state = {failed:false};
  static getDerivedStateFromError(){ return {failed:true}; }
  render(){ return this.state.failed ? this.props.native() : this.props.children; }
}

function Session({host,project,density,renderNative,menuOpen}) {
  const [tools,setTools] = Z.useState(false);
  const button = Z.useRef(null), back = Z.useRef(null), restore = Z.useRef(false);
  Z.useLayoutEffect(() => {
    if (!restore.current) return;
    (tools ? back : button).current?.focus({preventScroll:true});
    restore.current = false;
  }, [tools]);
  const switchTools = () => { restore.current = true; setTools(v => !v); };
  const more = <button type="button" ref={button} className="t3s-tools" aria-label="更多会话工具" title="更多会话工具" onClick={switchTools}><Sign kind="more"/></button>;
  if (tools || menuOpen) return <div className="t3s-details t3s-native-tools">
    <button type="button" ref={back} className="t3s-back" onClick={switchTools}><Sign kind="back"/>会话概览</button>{renderNative(density)}
  </div>;
  const name = host.activeProjectName || project?.title;
  const root = project?.workspaceRoot;
  const hasProject = Boolean(name || root);
  return <div className="t3s-details">
    {hasProject && <ProjectHeader name={name} root={root} more={more}/>}
    <Summary host={host} cwd={host.worktreePath || host.gitCwd || root} more={hasProject ? null : more}/>
  </div>;
}

export function Gate(props) {
  const enabled = Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,() => false);
  if (!enabled) return props.renderNative(props.density);
  const key = props.host.environmentId + "/" + props.host.threadId;
  return <NativeFallback key={key} native={() => props.renderNative(props.density)}><Session {...props}/></NativeFallback>;
}
