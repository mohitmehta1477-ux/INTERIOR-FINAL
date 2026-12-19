import { describe, expect, it } from 'vitest';
import { normalizeValue, preflightImport } from './import-preflight.mjs';

const parent = '11111111-1111-4111-8111-111111111111';
const child = '22222222-2222-4222-8222-222222222222';
const column = (name: string, type: string, nullable = false) => ({ table: 'projects', name, type, nullable });
const schema = {
  enums: {},
  columns: [column('id', 'uuid'), column('parent_project_id', 'uuid', true), column('quotation_id', 'uuid', true)],
  constraints: [
    { table: 'projects', name: 'projects_pkey', type: 'p', definition: 'PRIMARY KEY (id)' },
    { table: 'projects', name: 'projects_parent', type: 'f', definition: 'FOREIGN KEY (parent_project_id) REFERENCES projects(id)' },
  ],
  indexes: [{ table: 'projects', name: 'projects_origin_quote_unique', definition: 'CREATE UNIQUE INDEX projects_origin_quote_unique ON public.projects USING btree (quotation_id) WHERE (quotation_id IS NOT NULL)' }],
};
const row = (id: string, parentId: string | null, quotationId: string | null = null) => ({ id, parent_project_id: parentId, quotation_id: quotationId });

describe('Hostinger import preflight', () => {
  it('rejects duplicated originating quotation before any import', () => {
    const result = preflightImport(schema, { identityIds: [], tables: { projects: [row(parent, null, parent), row(child, parent, parent)] } });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('projects[1]: duplicate projects_origin_quote_unique');
  });
  it('orders the design parent before the execution child without disabling references', () => {
    const result = preflightImport(schema, { identityIds: [], tables: { projects: [row(child, parent), row(parent, null)] } });
    expect(result.ok).toBe(true);
    expect(result.rows.projects.map((r: { id: string }) => r.id)).toEqual([parent, child]);
  });
  it('rejects orphaned execution children', () => {
    const result = preflightImport(schema, { identityIds: [], tables: { projects: [row(child, parent)] } });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('projects[0]: missing reference projects_parent');
  });
  it('preserves decimal strings without floating point rounding', () => {
    expect(normalizeValue(column('total', 'numeric'), '12345678901234567890.1234567890', schema, false)).toBe('12345678901234567890.1234567890');
    expect(() => normalizeValue(column('total', 'numeric'), 0.1 + 0.2, schema, false)).toThrow('numeric-string-required');
    expect(() => normalizeValue(column('total', 'numeric'), '1.12345678901', schema, false)).toThrow('numeric-range');
  });
  it('normalizes timezone to UTC while retaining microseconds', () => {
    expect(normalizeValue(column('created_at', 'timestamptz'), '2026-10-21T23:47:12.123456+05:30', schema, false)).toBe('2026-10-21 18:17:12.123456');
    expect(() => normalizeValue(column('created_at', 'timestamptz'), '2026-10-21T23:47:12', schema, false)).toThrow('timezone-required');
  });
  it('rejects overlong indexed text rather than truncating', () => {
    expect(() => normalizeValue(column('key', 'text'), 'x'.repeat(192), schema, true)).toThrow('indexed-text-range-or-padding');
  });
  it('rejects missing source columns instead of substituting actor defaults', () => {
    const result = preflightImport(schema, { identityIds: [], tables: { projects: [{ id: parent }] } });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('projects[0].quotation_id: missing source column');
  });
  it('requires an identity manifest without importing sessions', () => {
    expect(preflightImport(schema, { tables: { projects: [] } }).errors).toContain('identityIds: verified identity mapping required');
  });
});