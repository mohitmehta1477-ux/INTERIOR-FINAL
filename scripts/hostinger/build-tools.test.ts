import { describe, expect, it, vi } from 'vitest';
import { ensureHostingerBuildTools, isHostingerBuild } from './build-tools.mjs';

describe('Hostinger build selection', () => {
  it('uses the Node server when the standard build has CRM_BACKEND=hostinger', () => {
    expect(isHostingerBuild({ CRM_BACKEND: 'hostinger' })).toBe(true);
  });

  it('forces the Node server for npm run build:hostinger without requiring an environment value', () => {
    expect(isHostingerBuild({}, ['--hostinger'])).toBe(true);
  });

  it('keeps the standard preview build unchanged outside Hostinger', () => {
    expect(isHostingerBuild({})).toBe(false);
  });
});

describe('Hostinger production-install recovery', () => {
  it('installs dev dependencies when Vite exists but esbuild is missing', async () => {
    const available = new Set(['vite', 'nitro', '@lovable.dev/vite-tanstack-config']);
    const run = vi.fn(async () => { available.add('esbuild'); return 0; });
    await ensureHostingerBuildTools(run, (name: string) => available.has(name));
    expect(run).toHaveBeenCalledExactlyOnceWith('npm', ['install', '--include=dev', '--legacy-peer-deps']);
  });

  it('does not install when all build tools are available', async () => {
    const run = vi.fn();
    await ensureHostingerBuildTools(run, () => true);
    expect(run).not.toHaveBeenCalled();
  });

  it('stops when dependency installation fails', async () => {
    await expect(ensureHostingerBuildTools(async () => 1, () => false))
      .rejects.toThrow('Unable to install Hostinger build dependencies.');
  });

  it('stops if an apparently successful install still leaves tools missing', async () => {
    await expect(ensureHostingerBuildTools(async () => 0, () => false))
      .rejects.toThrow('Unable to install Hostinger build dependencies.');
  });
});