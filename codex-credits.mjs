// Codex sends this balance as a decimal string, separately from rate-limit reset tokens.
export function codexCreditBalance(credits) {
  if (credits?.unlimited === true) return "unlimited";
  const value = typeof credits?.balance === "string" ? credits.balance.trim() : "";
  return /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)) ? value : null;
}
