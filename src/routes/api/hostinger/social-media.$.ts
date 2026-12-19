import { createFileRoute } from "@tanstack/react-router";

/**
 * Hostinger-only: a signed-in Social Media team member opens or plays a private file of a task they
 * may open. The packaged Hostinger runtime checks the session and the task, then streams the file.
 * 404 unless CRM_BACKEND=hostinger.
 */
export const Route = createFileRoute("/api/hostinger/social-media/$")({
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
