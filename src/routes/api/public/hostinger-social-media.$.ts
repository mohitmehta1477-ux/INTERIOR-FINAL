import { createFileRoute } from "@tanstack/react-router";

/**
 * Hostinger-only: Instagram downloads an approved social file from here through a two-hour link
 * created when an automatic post is sent. 404 unless CRM_BACKEND=hostinger; the link check and
 * the file read happen in the packaged Hostinger runtime, never in the Cloud bundle.
 */
export const Route = createFileRoute("/api/public/hostinger-social-media/$")({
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
