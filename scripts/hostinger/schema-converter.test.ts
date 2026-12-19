import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { convertSchema } from './schema-converter.mjs';

const schema = JSON.parse(readFileSync(new URL('../../deploy/hostinger/source-schema.json', import.meta.url), 'utf8'));
describe('Hostinger MySQL structural baseline', () => {
  it('retains one project per originating quotation to prevent duplicate execution children', () => {
    expect(convertSchema(schema).sql).toContain('UNIQUE KEY `projects_origin_quote_unique` (`quotation_id`)');
  });
  it('retains one vendor bid per project and vendor', () => {
    expect(convertSchema(schema).sql).toContain('CONSTRAINT `vendor_bids_project_id_vendor_id_key` UNIQUE (`project_id`, `vendor_id`)');
  });
  it('keeps personal and professional contact columns in separate tables', () => {
    const sql = convertSchema(schema).sql;
    const profiles = sql.split('CREATE TABLE `profiles` (')[1]?.split(') ENGINE=')[0];
    const personal = sql.split('CREATE TABLE `employee_personal_contacts` (')[1]?.split(') ENGINE=')[0];
    expect(profiles).toContain('`phone`');
    expect(profiles).not.toContain('`personal_phone`');
    expect(personal).toContain('`personal_phone`');
  });
  it('rejects unknown types instead of silently dropping columns', () => {
    expect(() => convertSchema({ columns: [{ table: 'x', name: 'id', type: 'unsupported' }], constraints: [], enums: {} })).toThrow('Unsupported source type');
  });
  it('preserves the existing single pending handover constraint without MariaDB-unsupported CASE columns', () => {
    const sql = convertSchema(schema).sql;
    expect(sql).not.toContain("CASE WHEN `status` = 'pending'");
    expect(sql).toContain('UNIQUE KEY `handovers_one_pending` (`migration_pending_project`)');
  });
});