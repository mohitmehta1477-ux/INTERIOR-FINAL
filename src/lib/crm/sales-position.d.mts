export type SalesPosition = 'head' | 'manager' | 'executive';
export function salesPosition(position: { title?: string | null; is_head?: boolean; default_role?: string | null }): SalesPosition;
export function validSalesParent(child: SalesPosition, parent: SalesPosition | null): boolean;