import Decimal from 'decimal.js';
export const Money = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
export function amount(value) {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error('exact-decimal-required');
  const result = new Money(value);
  if (!result.isFinite()) throw new Error('invalid-amount');
  return result;
}
export function jsonArray(value) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(parsed)) throw new Error('array-required');
  return parsed;
}
export function remainingStages(quote) {
  const total = amount(quote.total_amount);
  const advance = amount(quote.advance_amount);
  if (total.lte(0) || advance.lt(0) || advance.gt(total)) throw new Error('invalid-quotation-amounts');
  if (advance.gte(total.minus('0.5'))) return [];
  const schedule = jsonArray(quote.payment_schedule);
  if (schedule.length < 2) throw new Error('payment-stages-missing');
  const parts = schedule.slice(1).map((part) => {
    if (typeof part?.stage !== 'string' || !part.stage.trim()) throw new Error('payment-stage-name-required');
    // Existing JSON amounts are numbers; reject unsafe representations rather than rounding them.
    const raw = typeof part.amount === 'number' && Number.isFinite(part.amount) && Math.abs(part.amount) <= Number.MAX_SAFE_INTEGER ? String(part.amount) : part.amount;
    const value = amount(raw);
    if (value.lte(0) || value.decimalPlaces() > 10) throw new Error('invalid-payment-stage');
    return { stage: part.stage, amount: value.toFixed() };
  });
  const sum = parts.reduce((sum, p) => sum.plus(p.amount), new Money(0));
  if (sum.minus(total.minus(advance)).abs().gt('0.5')) throw new Error('payment-stage-balance-mismatch');
  return parts;
}