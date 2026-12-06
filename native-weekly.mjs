const byId = new Intl.Collator("en", {numeric:true});

export function nativeWeekly(provider, now) {
  const limits = provider.usageLimits;
  if (provider.enabled === false || provider.installed === false ||
      provider.auth?.status === "unauthenticated" || provider.auth?.action ||
      !limits || limits.unavailable || limits.needsUsageAccess || !Array.isArray(limits.windows)) return null;
  const weekly = limits.windows.filter(w => w.kind === "weekly");
  const window = provider.driver === "antigravity"
    ? weekly.find(w => w.id === "gemini-weekly")
    : weekly.find(w => w.id === "secondary") ?? weekly.find(w => !w.modelIds?.length);
  if (!window || !Number.isFinite(window.usedPercent) ||
      window.usedPercent < 0 || window.usedPercent > 100 ||
      (window.resetsAt != null && !(Date.parse(window.resetsAt) > now))) return null;
  return 100 - window.usedPercent;
}

export function headerAccounts(providers) {
  const entries = [];
  for (const driver of ["codex", "antigravity"]) {
    const group = (providers ?? []).filter(p => p.driver === driver)
      .sort((a,b) => byId.compare(a.instanceId,b.instanceId));
    group.forEach((provider,index) => {
      if (provider.enabled === false) return;
      const codex = driver === "codex";
      const name = codex ? (group.length === 1 ? "Codex" : "Codex " + (index + 1)) : "Gemini " + (index + 1);
      entries.push({provider,name,short:codex ? "C" : "G" + (index + 1),
        tone:codex ? "codex" : index % 2 ? "iris" : "gold"});
    });
  }
  return entries;
}
