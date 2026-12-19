import { spawn } from 'node:child_process';
import { ensureHostingerBuildTools, isHostingerBuild } from './build-tools.mjs';

// This script runs on Hostinger/CI only, not in the Lovable Worker runtime.
function run(cmd, args, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
      shell: process.platform === 'win32',
    });
    child.on('error', () => resolve(1));
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

// Install before importing any package that depends on omitted devDependencies.
try {
  await ensureHostingerBuildTools(run);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Unable to prepare build tools.');
  process.exit(1);
}
const hostinger = isHostingerBuild(process.env, process.argv.slice(2));
const buildCode = await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], hostinger ? {
  NITRO_PRESET: 'node-server',
  // An explicit Hostinger build must remain a Node build even when tested in the preview sandbox.
  LOVABLE_SANDBOX: '0',
  DEV_SERVER__PROJECT_PATH: '',
  // CRM_BACKEND=hostinger switches the browser to the Hostinger (MySQL) login and screens.
  VITE_CRM_BACKEND: process.env.CRM_BACKEND ?? 'hostinger',
} : {});
if (buildCode !== 0) process.exit(buildCode);
if (hostinger) {
  // Nitro cannot trace a deliberately dynamic runtime import. Include the full
  // account service inside its deployable output, independent of the source tree.
  const { packageAccountRuntime, packageStartRuntime } = await import('./package-runtime.mjs');
  await packageAccountRuntime('.output/server/hostinger');
  await packageStartRuntime('.output');
  console.log('Hostinger runtime and entry file packaged inside .output.');
}
