/** Sales managers retain reporting-chain access, not the head's whole pipeline. */
export function salesPosition(position) {
  if (position.is_head || position.default_role === 'sales_head') return 'head';
  return /\b(managers?|manger)\b/i.test(position.title ?? '') ? 'manager' : 'executive';
}

export function validSalesParent(child, parent) {
  return child === 'head' ? parent === null : child === 'manager' ? parent === 'head' : parent === 'manager';
}