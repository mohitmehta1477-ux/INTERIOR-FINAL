import type { QuotationItem } from './types';

/** Allocate the existing design fee, rather than charging it again per tick. */
export function splitInteriorDesignFee(
  total: number,
  selected: string[],
  serviceId: string | null,
): QuotationItem[] {
  const names = [...new Set(selected)];
  if (!names.length) return [];
  const cents = Math.max(0, Math.round(total * 100));
  const share = Math.floor(cents / names.length);
  const remainder = cents % names.length;
  return names.map((name, index) => {
    const amount = (share + (index < remainder ? 1 : 0)) / 100;
    return { service_id: serviceId, name, amount, rate: amount, quantity: 1, unit: 'nos', kind: 'manual' };
  });
}