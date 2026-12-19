import { createFileRoute } from "@tanstack/react-router";

/**
 * Hostinger biometric capture/bridge for standard Nitro startup (server/index.mjs).
 * 404 unless CRM_BACKEND=hostinger and BIOMETRIC_CAPTURE=on. Node-only code is loaded at
 * request time from the packaged Hostinger runtime, never bundled into Cloud.
 */
const handle = async ({ request }: { request: Request }) => {
  const { handleBiometricRequest } = await import("@/lib/hostinger-runtime.server");
  return handleBiometricRequest(request);
};

export const Route = createFileRoute("/api/public/biometric/$")({
  server: { handlers: { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle } },
});
