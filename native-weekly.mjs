import {balance, quotaWindows} from "./quotas.mjs";

const byId = new Intl.Collator("en", {numeric:true});

function currentLimits(provider) {
  const limits = provider.usageLimits;
  if (provider.enabled === false || provider.installed === false ||
      provider.auth?.status === "unauthenticated" || provider.auth?.action ||
      !limits || limits.unavailable || limits.needsUsageAccess || !Array.isArray(limits.windows)) return null;
  return limits;
}

function weeklyWindow(provider, windows) {
  const weekly = windows.filter(w => w.kind === "weekly");
  return provider.driver === "antigravity"
    ? weekly.find(w => w.id === "gemini-weekly")
    : weekly.find(w => w.id === "secondary") ?? weekly.find(w => !w.modelIds?.length);
}

export function nativeWeekly(provider, now) {
  return balance(weeklyWindow(provider, quotaWindows(currentLimits(provider)?.windows)), now);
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

export function nativeQuotaEntries(providers) {
  return headerAccounts(providers).map(({provider,name,short,tone})=>{
    const limits = currentLimits(provider);
    const windows = quotaWindows(limits?.windows).map(window=>{
      if (provider.driver === "codex") return window;
      const group = window.id.startsWith("gemini-") ? "Gemini" : window.id.startsWith("3p-") ? "Claude / GPT" : "";
      const label = group && window.kind === "weekly" ? group+" · 每周" :
        group && window.id.endsWith("-5h") ? group+" · 5 小时" : window.label;
      return {...window,quotaLabel:label};
    });
    const account = {name:provider.displayName || provider.instanceId,windows,checked:limits?.checkedAt,
      showCredits:provider.driver === "codex",
      credits:provider.auth?.status === "authenticated" ? limits?.codexCreditBalance : undefined};
    return {key:provider.instanceId,name,short,tone,account,accounts:[account],week:weeklyWindow(provider,windows)};
  });
}
