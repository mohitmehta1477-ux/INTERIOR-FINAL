import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/api/public/hostinger-lead-jobs')({ server: { handlers: {
 POST: async ({ request }) => {
   if (process.env['CRM_BACKEND'] !== 'hostinger') return new Response('Not found', { status: 404 });
   const { handleHostingerRequest } = await import('@/lib/hostinger-runtime.server');
   return handleHostingerRequest(request);
 },
} } });
