import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { setProjectNotificationPref } from "@/lib/projects.functions";

/** Lets the customer decide whether we email them about their project. */
export function ProjectNotifyToggle({
  projectId,
  notify,
}: {
  projectId: string;
  notify: boolean;
}) {
  const qc = useQueryClient();
  const setPref = useServerFn(setProjectNotificationPref);
  const [checked, setChecked] = useState(notify);

  const mutation = useMutation({
    mutationFn: (next: boolean) => setPref({ data: { projectId, notify: next } }),
    onSuccess: (_res, next) => {
      toast.success(
        next ? "We'll email you project updates." : "Project update emails paused.",
      );
      void qc.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (e: Error, next) => {
      setChecked(!next);
      toast.error(e.message);
    },
  });

  return (
    <div className="border-border mt-4 flex items-center justify-between gap-4 border-t pt-4">
      <div>
        <p className="text-sm font-medium">Email me project updates</p>
        <p className="text-muted-foreground text-xs">
          Turn this off to stop payment, team and progress emails for this project.
        </p>
      </div>
      <Switch
        checked={checked}
        disabled={mutation.isPending}
        onCheckedChange={(next) => {
          setChecked(next);
          mutation.mutate(next);
        }}
        aria-label="Email me project updates"
      />
    </div>
  );
}
