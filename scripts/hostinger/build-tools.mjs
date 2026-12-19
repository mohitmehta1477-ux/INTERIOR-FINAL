import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function hasTool(name) {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

export function isHostingerBuild(env, args = []) {
  return args.includes('--hostinger') || env.CRM_BACKEND === 'hostinger';
}

// Keep bootstrap imports built-in-only: production installs omit build packages.
export async function ensureHostingerBuildTools(run, toolAvailable = hasTool) {
  const tools = ['vite', 'esbuild', 'nitro', '@lovable.dev/vite-tanstack-config'];
  if (tools.every(toolAvailable)) return;
  console.log('Build tools missing — installing all dependencies (including dev)...');
  const code = await run('npm', ['install', '--include=dev', '--legacy-peer-deps']);
  if (code !== 0 || !tools.every(toolAvailable)) {
    throw new Error('Unable to install Hostinger build dependencies.');
  }
}