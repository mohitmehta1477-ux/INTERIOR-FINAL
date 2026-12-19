import { createFileRoute } from "@tanstack/react-router";

/**
 * Hostinger-only: Google or Meta sends the Super Admin's browser back here after "Connect".
 * 404 unless CRM_BACKEND=hostinger. The packaged Hostinger runtime checks the one-time value against the signed-in
 * Super Admin, exchanges the code on the server and answers with a redirect to the settings screen; no token or
 * code is ever returned to the browser.
 */
export const Route = createFileRoute("/api/public/hostinger-social-oauth/$provider")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (process.env["CRM_BACKEND"] !== "hostinger") return new Response("Not found", { status: 404 });
        const { handleHostingerRequest } = await import("@/lib/hostinger-runtime.server");
        return handleHostingerRequest(request);
      },
    },
  },
});
