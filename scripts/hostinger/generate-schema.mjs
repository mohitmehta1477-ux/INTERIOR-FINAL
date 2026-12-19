import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { convertSchema } from './schema-converter.mjs';

const root = new URL('../../deploy/hostinger/', import.meta.url);
const source = JSON.parse(await readFile(new URL('source-schema.json', root), 'utf8'));
const result = convertSchema(source);
await writeFile(new URL('mysql-baseline.sql', root), result.sql);
await writeFile(new URL('schema-review.json', root), JSON.stringify({ status: 'structural-baseline-only', tableCount: result.tableCount, columnCount: result.columnCount, review: result.review }, null, 2) + '\n');
console.log(`Generated ${result.tableCount} tables and ${result.columnCount} columns. Review requirements: ${result.review.length}.`);
console.log(`Output: ${fileURLToPath(new URL('mysql-baseline.sql', root))}`);