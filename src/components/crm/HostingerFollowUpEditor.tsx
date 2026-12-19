import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ActivityDialog } from './ActivityDialog';
import { db } from '@/lib/crm/db';
import { isHostingerBackend } from '@/lib/crm/backend';
import { hostingerEmailStatus, logHostingerFollowUp } from '@/lib/crm/adapter.hostinger';
import { type ActivityInput, type Lead } from '@/lib/crm/types';

/** Shared editor so the follow-up list and Head dashboard save through the same MySQL operation. */
export function useHostingerFollowUpEditor() {
  const qc = useQueryClient();
  const [active, setActive] = useState<Lead | null>(null);
  const activities = useQuery({ queryKey: ['activities'], queryFn: () => db.listActivities(), enabled: isHostingerBackend, refetchInterval: 30000, refetchOnWindowFocus: 'always' });
  const email = useQuery({ queryKey: ['hostinger-email-status'], queryFn: hostingerEmailStatus, enabled: isHostingerBackend && active !== null });
  const save = useMutation({
    mutationFn: ({ input, date }: { input: ActivityInput; date: string | null }) => logHostingerFollowUp(input, date),
    onSuccess: async () => {
      await Promise.all(['leads', 'activities', 'audit'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      setActive(null);
      toast.success('Activity and next follow-up saved.');
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const latest = new Map<string, NonNullable<typeof activities.data>[number]>();
  for (const activity of activities.data ?? []) {
    const previous = latest.get(activity.lead_id);
    if (!previous || activity.completed_at > previous.completed_at) latest.set(activity.lead_id, activity);
  }
  return {
    editFollowUp: setActive,
    latest,
    activityError: activities.error,
    followUpDialog: <ActivityDialog open={active !== null} onOpenChange={(open) => { if (!open && !save.isPending) setActive(null); }} leadId={active?.id ?? null} leadName={active?.name ?? ''} leadEmail={active?.email ?? null} currentFollowUp={active?.next_follow_up ?? null} saving={save.isPending} emailAvailable={email.data?.configured ?? false} emailQueued onSubmit={(input, date) => save.mutate({ input, date })} />,
  };
}