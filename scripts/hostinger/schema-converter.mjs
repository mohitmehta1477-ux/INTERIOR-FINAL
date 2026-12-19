const identifier = (value) => {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('Unsupported schema identifier');
  return `\`${value}\``;
};

const literal = (value) => `'${value.replaceAll("'", "''")}'`;

/** Structural baseline only: actor/date guards and authorization belong in services. */
export function convertSchema(schema) {
  const tables = new Map();
  const deferred = [];
  const review = [];
  const indexed = new Set();
  for (const index of schema.indexes ?? []) {
    const match = index.definition.match(/USING btree \(([^)]+)\)/);
    if (match) for (const col of match[1].split(',').map((x) => x.trim())) indexed.add(`${index.table}.${col}`);
  }
  for (const constraint of schema.constraints) {
    const match = constraint.definition.match(/(?:PRIMARY KEY|UNIQUE|FOREIGN KEY) \(([^)]+)\)/);
    if (match) for (const col of match[1].split(',').map((x) => x.trim())) indexed.add(`${constraint.table}.${col}`);
  }
  for (const column of schema.columns) {
    const { table, name, type, nullable, default: sourceDefault } = column;
    let targetType;
    if (type === 'uuid') targetType = 'CHAR(36) CHARACTER SET ascii COLLATE ascii_bin';
    else if (type === 'text') targetType = indexed.has(`${table}.${name}`) ? 'VARCHAR(191)' : 'LONGTEXT';
    else if (type === 'timestamptz') targetType = 'DATETIME(6)';
    else if (type === 'date') targetType = 'DATE';
    else if (type === 'bool') targetType = 'BOOLEAN';
    else if (type === 'int4') targetType = 'INT';
    else if (type === 'numeric') {
      targetType = `DECIMAL(${column.precision ?? 30},${column.scale ?? 10})`;
      if (!column.precision) review.push(`${table}.${name}: validate values against DECIMAL(30,10) before import.`);
    } else if (type === 'jsonb') targetType = 'JSON';
    else if (schema.enums[type]) targetType = `ENUM(${schema.enums[type].map(literal).join(',')})`;
    else throw new Error(`Unsupported source type: ${type}`);
    let targetDefault = '';
    if (sourceDefault === 'now()') targetDefault = ' DEFAULT CURRENT_TIMESTAMP(6)';
    else if (sourceDefault === 'true' || sourceDefault === 'false') targetDefault = ` DEFAULT ${sourceDefault === 'true' ? 1 : 0}`;
    else if (sourceDefault && /^-?\d+(\.\d+)?$/.test(sourceDefault)) targetDefault = ` DEFAULT ${sourceDefault}`;
    else if (sourceDefault?.endsWith('::jsonb')) {
      targetDefault = ` DEFAULT (${sourceDefault.slice(0, -7)})`;
    } else if (sourceDefault?.endsWith('::text') && /^'[^']*'::text$/.test(sourceDefault)) {
      const value = sourceDefault.slice(0, -6);
      targetDefault = targetType === 'LONGTEXT' ? ` DEFAULT (${value})` : ` DEFAULT ${value}`;
    } else if (sourceDefault) {
      review.push(`${table}.${name}: replace source default ${sourceDefault} in the authenticated service; no implicit MySQL default.`);
    }
    if (type === 'text' && indexed.has(`${table}.${name}`)) review.push(`${table}.${name}: validate indexed text length <= 191 before import; never truncate.`);
    const lines = tables.get(table) ?? [];
    lines.push(`  ${identifier(name)} ${targetType}${nullable ? ' NULL' : ' NOT NULL'}${targetDefault}`);
    tables.set(table, lines);
  }
  for (const constraint of schema.constraints) {
    const lines = tables.get(constraint.table);
    if (!lines) continue;
    const match = constraint.definition.match(/^(PRIMARY KEY|UNIQUE) \(([^)]+)\)$/);
    if (match) {
      const cols = match[2].split(',').map((x) => identifier(x.trim())).join(', ');
      lines.push(`  ${match[1] === 'PRIMARY KEY' ? 'PRIMARY KEY' : `CONSTRAINT ${identifier(constraint.name)} UNIQUE`} (${cols})`);
    } else if (constraint.type === 'f') {
      const fk = constraint.definition.match(/^FOREIGN KEY \(([^)]+)\) REFERENCES (?:(public|auth)\.)?([a-z_]+)\(([^)]+)\)(.*)$/);
      if (!fk) throw new Error(`Unsupported foreign key: ${constraint.name}`);
      if (fk[2] === 'auth') {
        review.push(`${constraint.table}.${constraint.name}: link to migrated identities after user import; do not reference Cloud auth tables.`);
      } else {
        deferred.push(`ALTER TABLE ${identifier(constraint.table)} ADD CONSTRAINT ${identifier(constraint.name)} FOREIGN KEY (${fk[1].split(',').map((x) => identifier(x.trim())).join(', ')}) REFERENCES ${identifier(fk[3])} (${fk[4].split(',').map((x) => identifier(x.trim())).join(', ')})${fk[5]};`);
      }
    } else if (constraint.type === 'c') {
      if (constraint.table === 'refund_requests' && constraint.name === 'refund_requests_amount_check') lines.push('  CONSTRAINT `refund_requests_amount_check` CHECK (`amount` > 0)');
      else review.push(`${constraint.table}.${constraint.name}: port check ${constraint.definition}`);
    } else throw new Error(`Unsupported constraint: ${constraint.name}`);
  }
  const constraintNames = new Set(schema.constraints.map((c) => c.name));
  for (const index of schema.indexes ?? []) {
    if (constraintNames.has(index.name)) continue;
    const lines = tables.get(index.table);
    if (!lines) throw new Error('Index references unknown table');
    if (index.name === 'handovers_one_pending') {
      // MariaDB (Hostinger) rejects CASE in generated columns (#1901), so this is a
      // plain column: server code MUST set it to project_id on pending handovers and
      // clear it on decision; the unique key still blocks duplicate pending handovers.
      lines.push('  `migration_pending_project` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL');
      lines.push('  UNIQUE KEY `handovers_one_pending` (`migration_pending_project`)');
      continue;
    }
    const match = index.definition.match(/^CREATE (UNIQUE )?INDEX \S+ ON public\.\S+ USING btree \(([^)]+)\)(.*)$/);
    if (!match) throw new Error(`Unsupported index: ${index.name}`);
    if (match[3] && index.name !== 'projects_origin_quote_unique') throw new Error(`Unsupported partial index: ${index.name}`);
    lines.push(`  ${match[1] ? 'UNIQUE ' : ''}KEY ${identifier(index.name)} (${match[2].split(',').map((x) => identifier(x.trim())).join(', ')})`);
  }
  const preamble = '-- MySQL 8.0.16+ STRUCTURAL BASELINE. Not a complete CRM backend.\n-- UTC timestamps; application-generated UUIDs; server authorization required.\n-- Apply only to a NEW empty database. Do not run against Cloud.\n';
  const sql = preamble + [...tables].map(([name, lines]) => `CREATE TABLE ${identifier(name)} (\n${lines.join(',\n')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;`).join('\n\n') + '\n\n' + deferred.join('\n') + '\n';
  return { sql, review: [...new Set(review)], tableCount: tables.size, columnCount: schema.columns.length };
}