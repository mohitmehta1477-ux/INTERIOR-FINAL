const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const columnsOf = (definition) => definition.split(',').map((x) => x.trim());
const keyOf = (row, columns) => JSON.stringify(columns.map((column) => row[column]));

function decimal(value, precision, scale) {
  // Monetary input stays a string; JavaScript float rounding is never an import conversion.
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error('numeric-string-required');
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  if (whole.replace(/^0+/, '').length > precision - scale || fraction.length > scale) throw new Error('numeric-range');
  return value;
}

function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('invalid-date');
  const d = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value || Number(value.slice(0, 4)) < 1000) throw new Error('invalid-date');
  return value;
}

export function normalizeValue(column, value, schema, indexed) {
  if (value === null) {
    if (!column.nullable) throw new Error('required-column');
    return null;
  }
  switch (column.type) {
    case 'uuid':
      if (typeof value !== 'string' || !uuid.test(value)) throw new Error('invalid-uuid');
      return value.toLowerCase();
    case 'text':
      if (typeof value !== 'string') throw new Error('invalid-text');
      if (indexed && (Array.from(value).length > 191 || value.endsWith(' '))) throw new Error('indexed-text-range-or-padding');
      return value;
    case 'bool':
      if (typeof value !== 'boolean') throw new Error('invalid-boolean');
      return value ? 1 : 0;
    case 'int4':
      if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) throw new Error('integer-range');
      return value;
    case 'numeric': return decimal(value, column.precision ?? 30, column.scale ?? 10);
    case 'date': return calendarDate(value);
    case 'timestamptz': {
      // Require a timezone, preserve sub-millisecond digits, normalize to UTC.
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) throw new Error('timezone-required');
      calendarDate(value.slice(0, 10));
      const time = value.slice(11, 19).split(':').map(Number);
      if (time[0] > 23 || time[1] > 59 || time[2] > 59) throw new Error('invalid-time');
      const date = new Date(value.replace(' ', 'T'));
      if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) throw new Error('invalid-time');
      const fraction = value.match(/\.(\d+)/)?.[1] ?? '';
      return date.toISOString().slice(0, 19).replace('T', ' ') + '.' + fraction.padEnd(6, '0');
    }
    case 'jsonb': {
      if (['items', 'services'].includes(column.name) && ['quotations', 'projects'].includes(column.table) && !Array.isArray(value)) throw new Error('array-json-required');
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('invalid-json');
      const output = JSON.stringify(value);
      if (output === undefined) throw new Error('invalid-json');
      return output;
    }
    default:
      if (!schema.enums[column.type]?.includes(value)) throw new Error('invalid-enum');
      return value;
  }
}

function rulesFor(schema) {
  const unique = [];
  const foreign = [];
  for (const c of schema.constraints) {
    const match = c.definition.match(/^(PRIMARY KEY|UNIQUE) \(([^)]+)\)$/);
    if (match) unique.push({ table: c.table, name: c.name, columns: columnsOf(match[2]) });
    if (c.type === 'f') {
      const fk = c.definition.match(/^FOREIGN KEY \(([^)]+)\) REFERENCES (?:(public|auth)\.)?([a-z_]+)\(([^)]+)\)/);
      if (!fk) throw new Error('unsupported-foreign-key');
      foreign.push({ table: c.table, name: c.name, columns: columnsOf(fk[1]), target: fk[3], targetColumns: columnsOf(fk[4]), auth: fk[2] === 'auth' });
    }
  }
  const seen = new Set(unique.map((x) => x.name));
  for (const index of schema.indexes ?? []) {
    if (seen.has(index.name)) continue;
    const match = index.definition.match(/^CREATE UNIQUE INDEX .* USING btree \(([^)]+)\)/);
    if (match) unique.push({ table: index.table, name: index.name, columns: columnsOf(match[1]), pending: index.name === 'handovers_one_pending' });
  }
  return { unique, foreign };
}

/** Complete JSON envelope only; errors identify location, never sensitive row values. */
export function preflightImport(schema, exported) {
  if (!exported || typeof exported !== 'object' || Array.isArray(exported)) return { ok: false, errors: ['export: object required'], rows: {}, order: [], counts: {} };
  const tables = [...new Set(schema.columns.map((c) => c.table))];
  const errors = [];
  const rows = {};
  const { unique, foreign } = rulesFor(schema);
  const indexed = new Set();
  for (const index of schema.indexes ?? []) {
    const match = index.definition.match(/USING btree \(([^)]+)\)/);
    if (match) for (const name of columnsOf(match[1])) indexed.add(`${index.table}.${name}`);
  }
  const identities = new Set();
  if (!Array.isArray(exported.identityIds)) errors.push('identityIds: verified identity mapping required');
  else for (const id of exported.identityIds) {
    if (typeof id !== 'string' || !uuid.test(id)) errors.push('identityIds: invalid identity ID');
    else identities.add(id.toLowerCase());
  }
  if (!exported.tables || typeof exported.tables !== 'object' || Array.isArray(exported.tables)) return { ok: false, errors: ['tables: complete export required'], rows: {}, order: [], counts: {} };
  for (const table of Object.keys(exported.tables)) if (!tables.includes(table)) errors.push(`${table}: unknown table`);
  for (const table of tables) {
    const columns = schema.columns.filter((c) => c.table === table);
    rows[table] = [];
    if (!Array.isArray(exported.tables[table])) { errors.push(`${table}: missing table array`); continue; }
    exported.tables[table].forEach((row, n) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push(`${table}[${n}]: invalid row`); return; }
      const normalized = {};
      for (const name of Object.keys(row)) if (!columns.some((c) => c.name === name)) errors.push(`${table}[${n}].${name}: unknown column`);
      for (const column of columns) {
        if (!Object.hasOwn(row, column.name)) { errors.push(`${table}[${n}].${column.name}: missing source column`); continue; }
        try { normalized[column.name] = normalizeValue(column, row[column.name], schema, indexed.has(`${table}.${column.name}`)); }
        catch (error) { errors.push(`${table}[${n}].${column.name}: ${error.message}`); }
      }
      rows[table].push(normalized);
    });
  }
  for (const rule of unique) {
    const seen = new Set();
    for (const [n, row] of rows[rule.table].entries()) {
      if (rule.pending && row.status !== 'pending') continue;
      if (rule.columns.some((c) => row[c] == null)) continue;
      const key = keyOf(row, rule.columns);
      if (seen.has(key)) errors.push(`${rule.table}[${n}]: duplicate ${rule.name}`);
      seen.add(key);
    }
  }
  for (const rule of foreign) {
    const keys = rule.auth ? identities : new Set(rows[rule.target].map((r) => keyOf(r, rule.targetColumns)));
    for (const [n, row] of rows[rule.table].entries()) {
      if (rule.columns.some((c) => row[c] == null)) continue;
      const key = rule.auth ? row[rule.columns[0]] : keyOf(row, rule.columns);
      if (!keys.has(key)) errors.push(`${rule.table}[${n}]: missing reference ${rule.name}`);
    }
  }
  for (const [n, row] of (rows.profiles ?? []).entries()) if (!identities.has(row.id)) errors.push(`profiles[${n}]: identity mapping missing`);
  for (const [n, row] of (rows.user_roles ?? []).entries()) if (!identities.has(row.user_id)) errors.push(`user_roles[${n}]: identity mapping missing`);
  for (const [n, row] of (rows.refund_requests ?? []).entries()) if (row.amount != null && (!/^-?\d+(?:\.\d+)?$/.test(row.amount) || row.amount.startsWith('-') || /^0+(?:\.0+)?$/.test(row.amount))) errors.push(`refund_requests[${n}]: amount must be positive`);
  // Topologically order tables and self-referencing rows without disabling FK checks.
  const order = [];
  const waiting = new Set(tables);
  while (waiting.size) {
    const next = [...waiting].filter((table) => foreign.filter((f) => f.table === table && !f.auth && f.target !== table).every((f) => !waiting.has(f.target)));
    if (!next.length) { errors.push('schema: cross-table dependency cycle requires reviewed import strategy'); break; }
    for (const table of next) { order.push(table); waiting.delete(table); }
  }
  for (const rule of foreign.filter((f) => !f.auth && f.table === f.target)) {
    const pending = [...rows[rule.table]];
    const sorted = [];
    const available = new Set();
    while (pending.length) {
      const n = pending.findIndex((row) => rule.columns.some((c) => row[c] == null) || available.has(keyOf(row, rule.columns)));
      if (n < 0) { errors.push(`${rule.table}: cyclic or missing parent reference`); break; }
      const [row] = pending.splice(n, 1);
      sorted.push(row); available.add(keyOf(row, rule.targetColumns));
    }
    rows[rule.table] = sorted;
  }
  return { ok: errors.length === 0, errors, rows, order, counts: Object.fromEntries(tables.map((table) => [table, exported.tables[table]?.length ?? 0])) };
}