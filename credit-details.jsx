export function CreditDetails({presentations}) {
  const rows = [];
  for (const [environmentId, entry] of presentations) {
    if (entry.connection?.phase !== "connected") continue;
    for (const provider of entry.serverConfig?.providers ?? []) {
      if (provider.driver !== "codex" || !provider.enabled || provider.auth?.status !== "authenticated") continue;
      const limits = provider.usageLimits;
      if (!limits || limits.unavailable || limits.needsUsageAccess) continue;
      rows.push({key:JSON.stringify([environmentId,provider.instanceId]),
        name:provider.displayName || provider.instanceId,environment:entry.entry.target.label,
        balance:limits.codexCreditBalance});
    }
  }
  if (!rows.length) return null;
  const formatter = new Intl.NumberFormat(undefined,{maximumFractionDigits:0});
  return <section className="flex flex-col gap-2" aria-label="Codex Credits">
    {rows.map(({key,name,environment,balance})=> {
      const value = balance === "unlimited" ? "∞" :
        balance != null && /^\d+(?:\.\d+)?$/.test(balance) ? formatter.format(Number(balance))+" credits" : "—";
      return <div key={key} className="flex items-center justify-between gap-4 rounded-xl border p-4 text-sm">
        <span>{rows.length===1 ? "Codex · Credits" : environment+" · "+name+" · Credits"}</span>
        <span className="tabular-nums" title={balance ?? undefined} data-t3p-credit-balance="">{value}</span>
      </div>;
    })}
  </section>;
}
