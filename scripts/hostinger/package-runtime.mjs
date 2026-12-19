import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Only the Hostinger build invokes this: no Node/MySQL imports enter Cloud SSR.
export async function packageAccountRuntime(outputDirectory) {
  await mkdir(outputDirectory, { recursive: true });
  await build({
    entryPoints: [fileURLToPath(new URL('../../deploy/hostinger/mysql/runtime.mjs', import.meta.url))],
    outfile: `${outputDirectory}/account-runtime.cjs`,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    // Bundle npm dependencies too; Hostinger may deploy only .output.
    packages: 'bundle',
    logLevel: 'warning',
  });
}

export async function packageStartRuntime(outputDirectory) {
  const startDirectory = `${outputDirectory}/scripts/hostinger`;
  await mkdir(startDirectory, { recursive: true });
  await build({
    entryPoints: [fileURLToPath(new URL('./output-start.mjs', import.meta.url))],
    outfile: `${startDirectory}/start.mjs`,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    // mysql2's CommonJS dependencies require Node builtins inside an ESM launcher.
    banner: { js: "import { createRequire as __hostingerCreateRequire } from 'node:module'; const require = __hostingerCreateRequire(import.meta.url);" },
    // Biometric capture and its database driver must work without source files.
    packages: 'bundle',
    logLevel: 'warning',
  });
}