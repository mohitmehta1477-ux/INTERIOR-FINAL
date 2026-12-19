type Handler = (request: Request) => Promise<Response>;
type RuntimeModule = { getAccountHandler: () => Handler; getBiometricHandler?: () => Handler };
/** The packaged account service exposes its request handler as getAccountHandler. */
function isRuntimeModule(mod: unknown): mod is RuntimeModule {
  return typeof mod === "object" && mod !== null && typeof Reflect.get(mod, "getAccountHandler") === "function";
}
let cached: Promise<Handler> | null = null;
let cachedBio: Promise<Handler> | null = null;
async function loadRuntime(): Promise<RuntimeModule> {
  const { existsSync } = await import("node:fs");
  const { pathToFileURL } = await import("node:url");
  let directory = new URL(".", import.meta.url);
  for (let depth = 0; depth < 5; depth += 1) {
    const file = new URL("hostinger/account-runtime.cjs", directory);
    if (existsSync(file)) {
      const mod: unknown = await import(/* @vite-ignore */ file.href);
      if (isRuntimeModule(mod)) return mod;
    }
    directory = new URL("../", directory);
  }
  const cwd = process.cwd();
  const roots = [process.env["HOSTINGER_APP_ROOT"], cwd, `${cwd}/..`, `${cwd}/../..`].filter((v): v is string => Boolean(v));
  for (const root of roots) for (const relative of [".output/server/hostinger/account-runtime.cjs", "hostinger/account-runtime.cjs", "deploy/hostinger/mysql/runtime.mjs"]) {
    const file = pathToFileURL(`${root}/${relative}`);
    if (existsSync(file)) { const mod: unknown = await import(/* @vite-ignore */ file.href); if (isRuntimeModule(mod)) return mod; }
  }
  throw new Error("hostinger-runtime-missing");
}
export async function handleHostingerRequest(request: Request): Promise<Response> {
  if (process.env["CRM_BACKEND"] !== "hostinger") return new Response("Not found", { status: 404 });
  try { cached ??= loadRuntime().then((m) => m.getAccountHandler()); return await (await cached)(request); }
  catch (error) {
    cached = null;
    const code = error instanceof Error ? error.message : '';
    const known: Record<string,string> = { 'hostinger-database-not-configured': 'Database settings are missing on the server.', 'hostinger-runtime-missing': 'Account service files are missing. Redeploy using npm run build:hostinger.', 'hostinger-origin-not-configured': 'HOSTINGER_APP_ORIGIN is missing on the server.' };
    console.error('hostinger account endpoint:', Object.hasOwn(known, code) ? code : 'service-unavailable');
    return Response.json({ error: known[code] ?? 'Account service is not available.' }, { status: 503 });
  }
}

/** Biometric receiver for standard Nitro startup. 404 unless the Hostinger build has capture switched on. */
export async function handleBiometricRequest(request: Request): Promise<Response> {
  if (process.env["CRM_BACKEND"] !== "hostinger" || process.env["BIOMETRIC_CAPTURE"] !== "on") return new Response("Not found", { status: 404 });
  try {
    cachedBio ??= loadRuntime().then((m) => { if (!m.getBiometricHandler) throw new Error("hostinger-runtime-missing"); return m.getBiometricHandler(); });
    return await (await cachedBio)(request);
  } catch (error) {
    cachedBio = null;
    console.error("biometric capture:", error instanceof Error && error.message === "hostinger-runtime-missing" ? "hostinger-runtime-missing" : "service-unavailable");
    return new Response("Service Unavailable", { status: 503, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
  }
}
