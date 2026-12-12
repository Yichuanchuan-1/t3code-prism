import {balance, quotaWindows} from "./quotas.mjs";

const byId = new Intl.Collator("en", {numeric:true});

function quotaIssue(provider) {
  const limits = provider.usageLimits;
  if (provider.enabled === false || provider.status === "disabled") return "账号已停用";
  if (provider.installed === false) return "T3 未找到提供方程序";
  if (provider.auth?.status === "unauthenticated" || provider.auth?.action) return "请在 T3 提供方设置中完成登录";
  if (limits?.needsUsageAccess) return "请在 T3 用量设置中授权读取额度";
  if (limits?.unavailable?.reason === "unsupported") return "此账号暂不支持查询额度";
  return "";
}

function currentLimits(provider, issue = quotaIssue(provider)) {
  const limits = provider.usageLimits;
  if (issue || limits?.unavailable || !Array.isArray(limits?.windows)) return null;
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
      if (provider.enabled === false || provider.status === "disabled") return;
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
    const issue = quotaIssue(provider);
    const limits = currentLimits(provider,issue);
    const windows = quotaWindows(limits?.windows).map(window=>{
      if (provider.driver === "codex") {
        return window.kind === "session" && window.windowDurationMins === 300
          ? {...window,quotaLabel:"5 小时"} : window;
      }
      const group = window.id.startsWith("gemini-") ? "Gemini" : window.id.startsWith("3p-") ? "Claude / GPT" : "";
      const label = group && window.kind === "weekly" ? group+" · 每周" :
        group && window.id.endsWith("-5h") ? group+" · 5 小时" : window.label;
      return {...window,quotaLabel:label};
    });
    const account = {name:provider.displayName || provider.instanceId,windows,checked:limits?.checkedAt,
      canRefresh:!issue, failedAt:provider.usageLimits?.unavailable ? provider.usageLimits.checkedAt : undefined,
      notice:issue || (provider.usageLimits?.unavailable ? "上次读取失败" : ""),
      showCredits:provider.driver === "codex",
      credits:provider.auth?.status === "authenticated" ? limits?.codexCreditBalance : undefined};
    return {key:provider.instanceId,name,short,tone,account,accounts:[account],week:weeklyWindow(provider,windows)};
  });
}
