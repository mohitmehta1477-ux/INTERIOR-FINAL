/** Whole rupees in Indian digit grouping; a dash when there is no amount. */
export function inr(n: number | null) {
  if (n == null) return "—";
  return "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n);
}
