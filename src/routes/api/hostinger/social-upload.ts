import { createFileRoute } from "@tanstack/react-router";

/**
 * Hostinger-only: receives one piece of a large Social Media file. The body is streamed to private
 * disk storage by the packaged Hostinger runtime after the session and the upload are checked.
 * 404 unless CRM_BACKEND=hostinger.
 */
export const Route = createFileRoute("/api/hostinger/social-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (process.env["CRM_BACKEND"] !== "hostinger") return new Response("Not found", { status: 404 });
        const { handleHostingerRequest } = await import("@/lib/hostinger-runtime.server");
        return handleHostingerRequest(request);
      },
    },
  },
});
