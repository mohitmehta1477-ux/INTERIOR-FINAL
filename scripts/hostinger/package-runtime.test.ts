import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { packageAccountRuntime, packageStartRuntime } from './package-runtime.mjs';

describe('Hostinger output-only account deployment', () => {
  it('loads the complete runtime without source files or installed dependencies', async () => {
    const root = await mkdtemp(join(tmpdir(), 'hostinger-output-'));
    try {
      await packageAccountRuntime(join(root, 'server/hostinger'));
      const url = pathToFileURL(join(root, 'server/hostinger/account-runtime.cjs')).href;
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        const { getAccountHandler } = await import(${JSON.stringify(url)});
        const handler = getAccountHandler({
          HOSTINGER_APP_ORIGIN: 'https://crm.example.invalid',
          HOSTINGER_MYSQL_HOST: 'localhost', HOSTINGER_MYSQL_DATABASE: 'test',
          HOSTINGER_MYSQL_USER: 'test', HOSTINGER_MYSQL_PASSWORD: 'test-only'
        });
        if (typeof handler !== 'function') process.exit(2);
      `], { cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8' });
      // An output-only deployment without mail settings must remain usable and report only a safe category.
      // With no reachable database the social queue reports one safe category line as well.
      expect(result.stderr.trim().split('\n')).toEqual(['hostinger email: settings-missing', 'hostinger social publishing: queue-unavailable']);
      expect(result.status).toBe(0);
    } finally { await rm(root, { recursive: true, force: true }); }
  }, 30_000);

  it('finds the packaged runtime relative to a Nitro chunk even with an unrelated working directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'hostinger-location-'));
    try {
      await packageAccountRuntime(join(root, 'server/hostinger'));
      await mkdir(join(root, 'unrelated'));
      const entry = join(root, 'server/chunks/routes/account.mjs');
      await build({
        entryPoints: ['src/routes/api/hostinger/account.ts'], outfile: entry,
        bundle: true, platform: 'node', format: 'esm',
        plugins: [{ name: 'route-test', setup(builder) {
          builder.onResolve({ filter: /^@tanstack\/react-router$/ }, () => ({ path: 'route', namespace: 'test' }));
          builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const createFileRoute = () => (options) => options;' }));
        } }],
      });
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        const { Route } = await import(${JSON.stringify(pathToFileURL(entry).href)});
        const response = await Route.server.handlers.POST({ request: new Request('https://crm.example.invalid/api/hostinger/account', { method: 'POST' }) });
        console.log(response.status, (await response.json()).error);
      `], { cwd: join(root, 'unrelated'), env: { PATH: process.env.PATH, CRM_BACKEND: 'hostinger', HOSTINGER_APP_ORIGIN: 'https://crm.example.invalid' }, encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe('503 Database settings are missing on the server.');
      expect(result.stderr).toContain('hostinger-database-not-configured');
      expect(result.stderr).not.toContain('hostinger-runtime-missing');
    } finally { await rm(root, { recursive: true, force: true }); }
  }, 30_000);

  it('starts through Hostinger\'s output-relative entry with bundled biometric support', async () => {
    const root = await mkdtemp(join(tmpdir(), 'hostinger-entry-'));
    try {
      await packageStartRuntime(root);
      await mkdir(join(root, 'server'));
      await mkdir(join(root, 'unrelated'));
      await writeFile(join(root, 'server/index.mjs'), `
        console.log(JSON.stringify({ host: process.env.HOST, root: process.env.HOSTINGER_APP_ROOT }));
      `);
      const result = spawnSync(process.execPath, [join(root, 'scripts/hostinger/start.mjs')], {
        cwd: join(root, 'unrelated'),
        env: { PATH: process.env.PATH, BIOMETRIC_CAPTURE: 'on' },
        encoding: 'utf8',
      });
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      // The launcher announces biometric capture first; the server's own line comes last.
      expect(JSON.parse(result.stdout.trim().split('\n').at(-1) ?? '')).toEqual({ host: '0.0.0.0', root });
    } finally { await rm(root, { recursive: true, force: true }); }
  }, 30_000);
});