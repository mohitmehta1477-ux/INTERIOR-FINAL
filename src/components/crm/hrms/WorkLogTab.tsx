import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/crm/db";
import { card, field } from "./shared";
import { todayIso } from "@/hooks/use-today";

/** Daily work update — every employee logs what they did, head can read it. */
export function WorkLogTab({ meId }: { meId: string }) {
  const qc = useQueryClient();
  const logs = useQuery({
    queryKey: ["work-logs", meId],
    queryFn: () => db.listWorkLogs(meId),
  });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => db.listProjects() });

  const [logDate, setLogDate] = useState(todayIso);
  const [projectId, setProjectId] = useState("");
  const [hours, setHours] = useState("");
  const [summary, setSummary] = useState("");

  const invalidate = () => qc.invalidateQueries({ queryKey: ["work-logs"] });

  const save = useMutation({
    mutationFn: () =>
      db.saveWorkLog({
        log_date: logDate,
        project_id: projectId || null,
        hours: hours ? Number(hours) : null,
        summary: summary.trim(),
      }),
    onSuccess: () => {
      toast.success("Work log saved");
      setSummary("");
      setHours("");
      void invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => db.deleteWorkLog(id),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const projectName = (id: string | null) =>
    (projects.data ?? []).find((p) => p.id === id)?.name ?? "—";

  return (
    <>
      <section className={card}>
        <h2 className="text-section">Today&apos;s work update</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <Label className="text-xs">Date</Label>
            <Input
              type="date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">Project</Label>
            <select
              className={field}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">No specific project</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Hours</Label>
            <Input
              type="number"
              min="0"
              step="0.5"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </div>
        </div>
        <div className="mt-3">
          <Label className="text-xs">What did you work on?</Label>
          <Textarea
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </div>
        <Button
          className="mt-4"
          disabled={!summary.trim() || save.isPending}
          onClick={() => save.mutate()}
        >
          Save work log
        </Button>
      </section>

      <section className={card}>
        <h2 className="text-section">My recent logs</h2>
        <div className="mt-4 space-y-2">
          {(logs.data ?? []).map((l) => (
            <div
              key={l.id}
              className="hairline bg-secondary/25 hover:bg-secondary/55 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors"
            >
              <span className="font-medium">{l.log_date}</span>
              <span className="text-muted-foreground">{projectName(l.project_id)}</span>
              <span className="text-muted-foreground text-xs">
                {l.hours ? `${l.hours} h` : "—"}
              </span>
              <span className="min-w-0 flex-1">{l.summary}</span>
              <Button size="sm" variant="ghost" onClick={() => remove.mutate(l.id)}>
                Delete
              </Button>
            </div>
          ))}
          {logs.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No work logs yet.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
