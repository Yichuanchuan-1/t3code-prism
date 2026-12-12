import {codexCreditBalance} from "./codex-credits.mjs";

// T3 supplies usedPercent. A Gemini pool belongs to one provider instance.
const byInstanceId = new Intl.Collator("en", {numeric:true});
const minute = 60_000;
const historyLifetime = 15 * minute;
export function historical(account, now = Date.now()) {
  return !!account?.stale || (account?.freshUntil != null && account.freshUntil <= now);
}

function geminiInstanceId(account, providers, source) {
  if (account.providerInstanceId) return account.providerInstanceId;
  const suffix = "-gemini-antigravity-cli";
  if (account.id?.endsWith(suffix)) return account.id.slice(0, -suffix.length);
  const label = account.label?.split(" · ")[0];
  const matches = providers.filter(p => p.displayName && p.displayName === label);
  if (matches.length === 1) return matches[0].instanceId;
  if (providers.length === 1) return providers[0].instanceId;
  if (!providers.length && source.id === "gemini-antigravity-cli" && account.id === source.id) return "antigravity";
  return null;
}

export function quotaWindows(raw) {
  return (raw || []).filter(w => Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100)
    .map(w => ({id: w.id, kind: w.kind, label: w.label || w.id, modelIds: w.modelIds || [],
      windowDurationMins:w.windowDurationMins, remaining: 100 - w.usedPercent, reset: w.resetsAt || null}));
}

export function readQuotas(snapshot) {
  const codex = [];
  const instances = snapshot.providers || [];
  const configuredGemini = instances.filter(p => p.driver === "antigravity");
  const gemini = new Map();
  const known = new Map(instances.map(p => [p.instanceId, p]));
  const available = p => p.enabled !== false && p.status !== "disabled";
  for (const p of instances.filter(available)) {
    const name = p.displayName || p.instanceId;
    if (p.driver === "antigravity") gemini.set(p.instanceId, {id:p.instanceId, name, windows:[], notice:"来源未提供额度"});
    if (p.driver !== "codex") continue;
    const limits = p.usageLimits;
    codex.push({id: p.instanceId, name, windows: quotaWindows(limits?.windows),
      checked: limits?.checkedAt, stale: !!limits?.unavailable, notice: limits?.unavailable ? "上次读取未成功" : ""});
  }
  for (const source of snapshot.sources || []) {
    for (const account of source.accounts || []) {
      if (account.driver !== "codex") continue;
      const limits = account.usageLimits;
      // A routing hub is a separate account source; its quotas cannot be added to a local login.
      codex.push({id: source.id + "/" + account.id, name: source.label + " · " + account.id,
        windows: quotaWindows(limits?.windows), checked: limits?.checkedAt || source.checkedAt,
        stale: !!(limits?.unavailable || source.error), notice: source.error || limits?.unavailable ? "上次读取未成功" : ""});
    }
    if (source.kind !== "http") continue;
    for (const account of source.quotaAccounts || []) {
      const raw = account.windows || [];
      const isGemini = account.id?.endsWith("gemini-antigravity-cli") ||
        raw.some(w => w.id === "gemini-weekly" || w.id === "gemini-5h");
      if (!isGemini) continue;
      const id = geminiInstanceId(account, configuredGemini, source);
      if (!id || (known.has(id) && (!available(known.get(id)) || known.get(id).driver !== "antigravity"))) continue;
      const name = known.get(id)?.displayName || account.label?.split(" · ")[0] || id;
      const bins = quotaWindows(raw.filter(w => !w.id?.startsWith("3p-")));
      // The native HTTP quota schema preserves account labels, but drops extra metadata fields.
      const stamp = / · (上次读取|读取于) (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/.exec(account.label || "");
      const timestamp = stamp ? Date.parse(stamp[2]) : NaN;
      const checked = Number.isFinite(timestamp) ? stamp[2] : source.checkedAt;
      const status = / · (待确认账号|读取中|暂时无法读取)$/.exec(account.label || "")?.[1];
      if (Number.isFinite(timestamp)) for (const w of bins) w.validUntil = timestamp + historyLifetime;
      const previous = gemini.get(id);
      if (previous?.windows.length && (!bins.length ||
        (Date.parse(previous.checked) || 0) > (Date.parse(checked) || 0))) continue;
      gemini.set(id, {id, name, windows:bins, checked, sourceId:source.id,
        freshUntil:Number.isFinite(timestamp) ? timestamp + 4 * minute : undefined,
        stale:!!source.error || stamp?.[1] === "上次读取", notice:status || (source.error ? "上次读取未成功" : "")});
    }
  }
  const primary = codex.find(a => a.id === snapshot.active) || codex.find(a => weekly(a,snapshot.model)) || codex[0];
  const entries = [{key:"codex", name:"Codex", tone:"codex", accounts:codex, account:primary, week:weekly(primary,snapshot.model)}];
  // Include disabled configured IDs in the ordering so hiding Gemini 1 does not relabel Gemini 2.
  const order = [...new Set([...configuredGemini.map(p=>p.instanceId), ...gemini.keys()])].sort(byInstanceId.compare);
  for (const [index,id] of order.entries()) {
    const account = gemini.get(id);
    if (!account) continue;
    const weeks = account.windows.filter(w => w.kind === "weekly");
    const week = weeks.find(w => w.id === "gemini-weekly") || weekly(account, snapshot.active === id ? snapshot.model : null) ||
      (weeks.length === 1 ? weeks[0] : undefined);
    entries.push({key:"gemini/"+id, name:"Gemini "+(index+1), tone:index%2 ? "iris" : "gold",
      account, accounts:[account], week});
  }
  return entries;
}

export function weekly(account, model) {
  const weeks = account?.windows.filter(w => w.kind === "weekly") || [];
  return weeks.find(w => !w.modelIds.length) || weeks.find(w => model && w.modelIds.includes(model));
}

export function balance(w, now = Date.now()) {
  if (!w || w.validUntil <= now || (w.reset && !(Date.parse(w.reset) > now))) return null;
  return w.remaining;
}

function providerDiagnostic(p) {
  if (p.installed === false) return "T3 未找到提供方程序";
  if (p.auth?.status === "unauthenticated" || p.auth?.action) return "请在 T3 提供方设置中检查登录";
  return p.status === "error" || p.status === "warning" ? "T3 报告提供方异常，可在提供方设置中查看原因" : "";
}

// Retain a reading across a failed poll only for the same authenticated account.
export function createQuotaReader() {
  let previous = new Map();
  return (snapshot, now = Date.now()) => {
    const next = new Map(), entries = readQuotas(snapshot);
    for (const entry of entries) {
      for (const account of entry.accounts) {
        const p = snapshot.providers?.find(p => p.instanceId === account.id);
        if (!p) continue;
        account.diagnostic = providerDiagnostic(p);
        const auth = p.auth;
        const identity = auth?.status === "authenticated" && (auth.email || auth.profileId)
          ? JSON.stringify([auth.email,auth.profileId,auth.workspaceId,auth.endpoint]) : null;
        const key = JSON.stringify([snapshot.environment,account.id]);
        const prior = previous.get(key);
        const changed = prior && prior.identity !== identity;
        const blockedThrough = changed ? Math.max(prior.blockedThrough,prior.lastChecked) : prior?.blockedThrough ?? -Infinity;
        const checked = Date.parse(account.checked);
        const lastChecked = Math.max(prior?.lastChecked ?? -Infinity,Number.isFinite(checked) ? checked : -Infinity);
        const state = {identity,blockedThrough,lastChecked,saved:null};
        next.set(key,state);
        if (auth?.status === "unauthenticated" || (account.windows.length && blockedThrough !== -Infinity && !(checked > blockedThrough))) {
          account.windows = [];
          account.notice = "等待当前账号的额度读数";
        } else if (account.windows.length) {
          if (account.stale) {
            if (!Number.isFinite(checked) || checked > now) account.windows = [];
            for (const w of account.windows) w.validUntil = checked + historyLifetime;
          }
          if (identity && checked <= now && now-checked < historyLifetime) state.saved = account;
        } else if (identity && !changed && prior?.saved) {
          const saved = prior.saved, at = Date.parse(saved.checked);
          const failed = entry.key === "codex" ? p.usageLimits?.unavailable :
            snapshot.sources?.some(s => s.id === saved.sourceId && s.error && !s.quotaAccounts?.length);
          if (failed && at <= now && now-at < historyLifetime) {
            Object.assign(account, {checked:saved.checked,stale:true,notice:"等待刷新",
              windows:saved.windows.map(w=>({...w,validUntil:at+historyLifetime}))});
            state.saved = saved;
          }
        }
        if (entry.account === account && !account.windows.includes(entry.week)) entry.week = weekly(account,snapshot.model);
      }
    }
    previous = next;
    return entries;
  };
}

export function percent(value) {
  if (value === null || value === undefined) return "—";
  if (value > 0 && value < 1) return "<1";
  if (value > 99 && value < 100) return ">99";
  return String(Math.round(value));
}

export function detailedPercent(value) {
  if (value > 0 && value < .05) return "<0.1%";
  if (value < 100 && value > 99.95) return ">99.9%";
  return new Intl.NumberFormat("zh-CN",{maximumFractionDigits:1}).format(value)+"%";
}

export function formatCodexCredits(balance) {
  if (balance === "unlimited") return "∞";
  if (codexCreditBalance({balance}) === null) return "—";
  return new Intl.NumberFormat(undefined,{maximumFractionDigits:0}).format(Number(balance))+" credits";
}

export function resetTime(time) {
  if (!time || !Number.isFinite(Date.parse(time))) return "";
  return new Intl.DateTimeFormat("zh-CN", {month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(time));
}

const hour = 60 * minute;
const day = 24 * hour;

export function readingAge(checked, now) {
  const elapsed = now - Date.parse(checked);
  if (!Number.isFinite(elapsed)) return "";
  if (elapsed < -minute) return "读取于 " + resetTime(checked);
  if (elapsed < minute) return "刚刚读取";
  if (elapsed < hour) return Math.floor(elapsed / minute) + " 分钟前读取";
  if (elapsed < day) return Math.floor(elapsed / hour) + " 小时前读取";
  return Math.floor(elapsed / day) + " 天前读取";
}

export function resetLabel(reset, now, absolute) {
  const remaining = Date.parse(reset) - now;
  if (!Number.isFinite(remaining)) return "";
  if (remaining <= 0) return "已到重置时间";
  if (absolute) return "重置 " + resetTime(reset);
  if (remaining < minute) return "1 分钟内重置";
  const minutes = Math.ceil(remaining / minute);
  const hours = Math.floor(minutes / 60);
  const parts = hours >= 24
    ? [Math.floor(hours / 24) + " 天", hours % 24 && hours % 24 + " 小时"]
    : [hours && hours + " 小时", minutes % 60 && minutes % 60 + " 分钟"];
  return parts.filter(Boolean).join(" ") + "后重置";
}
