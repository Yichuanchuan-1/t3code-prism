import {collectAgents, collectResults, duration, isActive, latestWork, recentWindow, visibleWork} from "./session-activity.mjs";

const none = Object.freeze([]);
const labels = {pending:"排队中", running:"运行中", waiting:"等待中", completed:"已完成", failed:"失败", cancelled:"已取消", interrupted:"已中断"};

function Sign({kind}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "file" ? <><path d="M14 2.8H6.5A1.5 1.5 0 0 0 5 4.3v15.4a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M8.8 12.3h6.4M8.8 15.8h4.5"/></> :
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
function Timer({row}) {
  const live = isActive(row.phase) && row.started != null;
  const now = Z.useSyncExternalStore(live ? watchClock : noTick, live ? readClock : still, still);
  const time = duration(row, now);
  const fallback = row.phase === "pending" ? labels.pending : "";
  return <span className="t3s-time" title={time ? (live ? "已运行 " : "总耗时 ") + time : undefined}>{time || fallback}</span>;
}

function TaskRow({row, threadRef, providers}) {
  const navigate = Zo();
  const bind = $b();
  const remote = uw(threadRef, row.remote, row.title);
  const choices = providers.get(row.remote?.environmentId ?? threadRef.environmentId) ?? none;
  const provider = choices.find(p => p.instanceId === row.providerId);
  const entries = Z.useMemo(() => kn(choices), [choices]);
  const badge = Z.createElement(pU, {driver: provider?.driver ?? row.driver, provider, providerEntries: entries, status: row.phase});
  const state = row.waitLabel || labels[row.phase] || "";
  const accessible = [row.title, state].filter(Boolean).join(" · ");
  const info = [row.title, row.progress, state].filter(Boolean).join("\n");
  const content = <>{badge}<span className="t3s-name">{row.title}</span>{row.waitLabel && <small>{row.waitLabel}</small>}<Timer row={row}/></>;
  const props = {className:"t3s-row", title:info, "data-phase":row.phase, "data-provider":provider?.driver ?? row.driver ?? "", "aria-label":accessible};
  if (!remote && !row.local) return <div {...props}>{content}</div>;
  const open = remote ? remote.open : intent => Cp({
    threadRef: Ur(threadRef.environmentId, row.local), panelRef: threadRef, intent,
    navigate: target => void navigate({to:"/$environmentId/$threadId", params:nm(target)}),
  });
  const handlers = remote ? bind(open, {panel:remote.mode === "linked"}) : bind(open);
  return <button type="button" {...props} {...handlers}>{content}</button>;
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
    return <button className="t3s-row t3s-file" type="button" title={f.path || f.name} key={f.path || f.attachment.id}
      onClick={open}><Sign kind="file"/><span className="t3s-name">{f.name}</span></button>;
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
    {root && <p className="t3s-project-path" aria-label={"项目根目录 " + root} title={root} dir="ltr">{root.split(/(?<=[\\/])/u).map((part,i) =>
      <Z.Fragment key={i}>{i > 0 && <wbr/>}{part}</Z.Fragment>)}</p>}
  </header>;
}

function Summary({host, cwd, more}) {
  const ref = Z.useMemo(() => Ur(host.environmentId, host.threadId), [host.environmentId, host.threadId]);
  const projection = gs(host.isServerThread ? ref : null)?.projection;
  const current = projection?.thread.id === host.threadId ? projection : null;
  const related = bs(ref);
  const environments = Z.useMemo(() => [host.environmentId], [host.environmentId]);
  const all = _u(environments).snapshots.find(item => item.environmentId === host.environmentId)?.snapshot.threads;
  const providers = av();
  const projects = Os();
  const raw = current?.subagents ?? none;
  const rows = Z.useMemo(() => collectAgents({threadId: host.threadId, records: raw,
    normalized: br(raw), summaries:[...related, ...(all ?? none)], cleanTitle:xt}), [host.threadId,raw,related,all]);
  const main = Z.useMemo(() => current ? latestWork(current, Rt(current)) : null, [current]);
  const [clock,setClock] = Z.useState(Date.now);
  const now = Math.max(clock,Date.now());
  const {active,recent,stopped} = visibleWork(rows,main,now);
  const fresh = recent && now - recent.finished < recentWindow;
  Z.useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setClock(Date.now()), Math.max(1, recent.finished + recentWindow - Date.now()));
    return () => clearTimeout(timer);
  }, [fresh, recent?.key, recent?.finished]);
  const childThread = recent?.local && (related.find(t => t.id === recent.local) ?? all?.find(t => t.id === recent.local));
  const cwdOfChild = childThread && (childThread.worktreePath ||
    projects.find(p => p.environmentId === host.environmentId && p.id === childThread.projectId)?.workspaceRoot);
  const files = Z.useMemo(() => collectResults(main, current?.messages ?? none, recent,
    (body,childId) => {
      const base = childId ? cwdOfChild : cwd;
      const links = t3PrismResultLinks(body, base || undefined);
      return base ? links : links.filter(f => /^(?:[a-z]:[\\/]|[\\/])/i.test(f.path));
    }, path => t3PrismResultFile(path,cwd)),
    [main, current?.messages, recent, cwd, cwdOfChild]);
  const row = r => <TaskRow key={r.key} row={r} threadRef={ref} providers={providers}/>;
  if (!active.length && !files.length && !recent && !stopped) {
    const empty = !host.isServerThread ? "开始对话后，可在这里查看任务进展。" :
      !current ? "正在读取会话…" : main?.phase === "completed" ? "本轮已完成，回复见对话。" : "暂无进行中的任务。";
    return <section><Heading tools={more}>会话详情</Heading><p className="t3s-empty">{empty}</p></section>;
  }
  return <>
    {active.length > 0 && <section><Heading tools={more}>{active.includes(main) ? "正在工作" : "正在工作的子智能体"}
      {active.length > 1 && <span className="t3s-count">{active.length}</span>}</Heading>
      <div className="t3s-list">{active.map(row)}</div></section>}
    {recent && <section><Heading tools={!active.length && more}>
      {(fresh ? "刚完成的" : "最近完成的") + (recent === main ? "任务" : "子智能体")}</Heading>{row(recent)}</section>}
    {files.length > 0 && <section><Heading tools={!active.length && !recent && more}>本轮产物</Heading>
      <ResultRows key={main.key} files={files} threadRef={ref}/></section>}
    {stopped && <section><Heading tools={!active.length && !files.length && !recent && more}>{labels[stopped.phase]}</Heading>{row(stopped)}</section>}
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
