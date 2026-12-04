// T3 supplies usedPercent. A Gemini pool belongs to one provider instance.
const byInstanceId = new Intl.Collator("en", {numeric:true});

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

function windows(raw) {
  return (raw || []).filter(w => Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100)
    .map(w => ({id: w.id, kind: w.kind, label: w.label || w.id, modelIds: w.modelIds || [],
      remaining: 100 - w.usedPercent, reset: w.resetsAt || null}));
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
    codex.push({id: p.instanceId, name, windows: windows(limits?.windows),
      checked: limits?.checkedAt, stale: !!limits?.unavailable, notice: limits?.unavailable ? "上次读取未成功" : ""});
  }
  for (const source of snapshot.sources || []) {
    for (const account of source.accounts || []) {
      if (account.driver !== "codex") continue;
      const limits = account.usageLimits;
      // A routing hub is a separate account source; its quotas cannot be added to a local login.
      codex.push({id: source.id + "/" + account.id, name: source.label + " · " + account.id,
        windows: windows(limits?.windows), checked: limits?.checkedAt || source.checkedAt,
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
      const bins = windows(raw.filter(w => !w.id?.startsWith("3p-")));
      const previous = gemini.get(id);
      if (previous?.windows.length && (!bins.length ||
        (Date.parse(previous.checked) || 0) > (Date.parse(source.checkedAt) || 0))) continue;
      gemini.set(id, {id, name, windows:bins, checked:source.checkedAt,
        stale:!!source.error, notice:source.error ? "上次读取未成功" : ""});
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
  if (!w || (w.reset && Date.parse(w.reset) <= now)) return null;
  return w.remaining;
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

export function resetTime(time) {
  if (!time || !Number.isFinite(Date.parse(time))) return "";
  return new Intl.DateTimeFormat("zh-CN", {month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(time));
}
