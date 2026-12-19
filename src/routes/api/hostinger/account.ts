import { createFileRoute } from "@tanstack/react-router";

/**
 * Hostinger-only account endpoint (login, session, employees, passwords).
 * Disabled (404) unless the server runs with CRM_BACKEND=hostinger. The MySQL
 * code lives outside the bundle under deploy/hostinger and is loaded at request
 * time, so it never enters the Lovable Cloud runtime.
 */
export const Route = createFileRoute("/api/hostinger/account")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (process.env["CRM_BACKEND"] !== "hostinger") {
          return new Response("Not found", { status: 404 });
        }
        try {
          const { handleHostingerRequest } = await import('@/lib/hostinger-runtime.server');
          return await handleHostingerRequest(request);
        } catch (error) {
          const code = error instanceof Error ? error.message : "";
          const message =
            code === "hostinger-database-not-configured"
              ? "Database settings are missing on the server."
              : code === "hostinger-runtime-missing"
                ? "Account service files are missing. Redeploy using npm run build:hostinger."
              : code === "hostinger-origin-not-configured"
                ? "HOSTINGER_APP_ORIGIN is missing on the server."
                : "Account service is not available.";
          console.error("hostinger account endpoint:", ['hostinger-database-not-configured', 'hostinger-runtime-missing', 'hostinger-origin-not-configured'].includes(code) ? code : 'service-unavailable');
          return Response.json({ error: message }, { status: 503 });
        }
      },
    },
  },
});
