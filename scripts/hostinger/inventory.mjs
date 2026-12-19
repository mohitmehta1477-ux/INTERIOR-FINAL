import { readdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
async function walk(path) {
  const entries = await readdir(path, { withFileTypes: true });
  const groups = await Promise.all(entries.map((e) => e.isDirectory() ? walk(`${path}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${path}/${e.name}`] : []));
  return groups.flat();
}
const files = await walk(`${root}/src`);
const paths = [];
for (const path of files.toSorted()) {
  if (path.includes('/integrations/supabase/') || path.endsWith('routeTree.gen.ts')) continue;
  const code = await readFile(path, 'utf8');
  const count = (pattern) => [...code.matchAll(pattern)].length;
  const entry = {
    path: relative(root, path),
    serverFunctions: count(/createServerFn\s*\(/g),
    tables: [...new Set([...code.matchAll(/\.from\s*\(\s*["']([^"']+)["']/g)].map((m) => m[1]))],
    rpcs: [...new Set([...code.matchAll(/\.rpc\s*\(\s*["']([^"']+)["']/g)].map((m) => m[1]))],
    authCalls: count(/\.auth\./g), storageCalls: count(/\.storage\b/g),
    usesCloudBoundary: /@\/integrations\/supabase\//.test(code),
    migrationStatus: 'pending',
  };
  if (entry.serverFunctions || entry.tables.length || entry.rpcs.length || entry.authCalls || entry.storageCalls || entry.usesCloudBoundary) paths.push(entry);
}
const output = { status: 'static-inventory-not-runtime-verification', summary: { files: paths.length, serverFunctions: paths.reduce((sum, p) => sum + p.serverFunctions, 0) }, paths };
await writeFile(`${root}/deploy/hostinger/service-inventory.json`, JSON.stringify(output, null, 2) + '\n');
console.log(`Recorded ${paths.length} feature paths and ${output.summary.serverFunctions} server declarations; all remain pending conversion.`);