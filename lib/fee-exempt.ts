/** Fee exemption with optional expiry. Empty `until` = permanent (legacy behaviour). */
export function feeExemptActive(exempt: boolean, until: string | null | undefined, now: Date = new Date()) {
  if (!exempt) return false;
  if (!until) return true;
  const end = Date.parse(until);
  if (!Number.isFinite(end)) return true;
  return now.getTime() < end;
}
export function addMonthsIso(from: Date, months: number) {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + Math.max(0, Math.round(months)));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}
