import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/crm/db";
import { isHostingerBackend } from "@/lib/crm/backend";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    if (isHostingerBackend) {
      const id = await db.getCurrentUserId().catch(() => null);
      if (!id) throw redirect({ to: "/" });
      return { user: { id } };
    }
    // getSession() reads the locally cached token — no network hop on every navigation.
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user) throw redirect({ to: "/" });
    return { user: data.session.user };
  },
  component: () => <Outlet />,
});
