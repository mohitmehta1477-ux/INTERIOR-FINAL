import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Bell, CheckCheck } from "lucide-react";
import { useEffect } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { isHostingerBackend } from "@/lib/crm/backend";
import { listHostingerNotifications, markHostingerNotificationsRead } from "@/lib/crm/adapter.hostinger";

export interface AppNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

const KEY = ["notifications"] as const;

async function listNotifications(): Promise<AppNotification[]> {
  if (isHostingerBackend) return listHostingerNotifications();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, body, link, is_read, created_at")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  return data ?? [];
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const list = useQuery({
    queryKey: KEY,
    queryFn: listNotifications,
    refetchInterval: 60_000,
  });

  // Live updates so approvals and payment events land without a refresh.
  useEffect(() => {
    // Hostinger has no live feed; the list refreshes every minute instead.
    if (isHostingerBackend) return;
    const channelName = `notifications-feed-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications" },
        () => void qc.invalidateQueries({ queryKey: KEY }),
      )
      .subscribe();
    return () => void supabase.removeChannel(channel);
  }, [qc]);

  const markAll = useMutation({
    mutationFn: async () => {
      if (isHostingerBackend) return markHostingerNotificationsRead();
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("is_read", false);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });

  const markOne = useMutation({
    mutationFn: async (id: string) => {
      if (isHostingerBackend) return markHostingerNotificationsRead(id);
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });

  const items = list.data ?? [];
  const unread = items.filter((n) => !n.is_read).length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `${unread} unread notifications` : "Notifications"}
        >
          <Bell className="size-5" />
          {unread > 0 ? (
            <span className="bg-destructive text-destructive-foreground absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-4">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="hairline flex items-center justify-between border-b px-3 py-2.5">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
            >
              <CheckCheck className="size-3.5" /> Mark all read
            </Button>
          ) : null}
        </div>

        <ScrollArea className="max-h-[60vh]">
          {items.length === 0 ? (
            <p className="text-muted-foreground px-3 py-8 text-center text-sm">
              {list.isLoading ? "Loading…" : "Nothing new right now."}
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className="hover:bg-accent/60 flex w-full flex-col items-start gap-1 px-3 py-2.5 text-left transition-colors"
                    onClick={() => {
                      if (!n.is_read) markOne.mutate(n.id);
                      if (n.link?.startsWith("/")) void navigate({ to: n.link });
                    }}
                  >
                    <span className="flex w-full items-start justify-between gap-2">
                      <span className="text-sm font-medium leading-snug">
                        {n.title}
                      </span>
                      {!n.is_read ? (
                        <Badge variant="info" className="shrink-0 text-[10px]">
                          New
                        </Badge>
                      ) : null}
                    </span>
                    {n.body ? (
                      <span className="text-muted-foreground line-clamp-2 text-xs">
                        {n.body}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground text-[11px]">
                      {timeAgo(n.created_at)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
