import { createFileRoute } from "@tanstack/react-router";
async function receive({ request }: { request: Request }) {
  const { handleHostingerRequest } = await import("@/lib/hostinger-runtime.server");
  return handleHostingerRequest(request);
}
export const Route = createFileRoute("/api/public/social-webhook")({
  server: { handlers: { GET: receive, POST: receive } },
});
