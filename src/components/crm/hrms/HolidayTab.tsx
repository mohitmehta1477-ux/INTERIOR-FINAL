import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { card } from "./shared";
import { todayIso, useToday } from "@/hooks/use-today";

/** Company holiday calendar — everyone reads it, HR maintains it. */
export function HolidayTab({ manage }: { manage: boolean }) {
  const qc = useQueryClient();
  const holidays = useQuery({ queryKey: ["holidays"], queryFn: () => db.listHolidays() });
  const [date, setDate] = useState(todayIso);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const invalidate = () => qc.invalidateQueries({ queryKey: ["holidays"] });

  const save = useMutation({
    mutationFn: () =>
      db.saveHoliday({
        holiday_date: date,
        title: title.trim(),
        description: description.trim() || null,
      }),
    onSuccess: () => {
      toast.success("Holiday added");
      setTitle("");
      setDescription("");
      void invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => db.deleteHoliday(id),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const today = useToday();

  return (
    <>
      {manage ? (
        <section className={card}>
          <h2 className="text-section">Add a holiday</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-xs">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Occasion</Label>
              <Input
                value={title}
                placeholder="Diwali"
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Note</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <Button
            className="mt-4"
            disabled={!title.trim() || save.isPending}
            onClick={() => save.mutate()}
          >
            Add holiday
          </Button>
        </section>
      ) : null}

      <section className={card}>
        <h2 className="text-section">Holiday calendar</h2>
        <div className="mt-4 space-y-2">
          {(holidays.data ?? []).map((h) => (
            <div
              key={h.id}
              className="hairline bg-secondary/25 hover:bg-secondary/55 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors"
            >
              <span className="font-medium">{h.title}</span>
              <span className="text-muted-foreground">
                {new Date(`${h.holiday_date}T00:00:00`).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  weekday: "short",
                })}
              </span>
              <span className="text-muted-foreground text-xs">{h.description || "—"}</span>
              {h.holiday_date >= today ? (
                <span className="pill pill-active">Upcoming</span>
              ) : (
                <span className="text-muted-foreground text-xs">Past</span>
              )}
              {manage ? (
                <Button size="sm" variant="ghost" onClick={() => remove.mutate(h.id)}>
                  Remove
                </Button>
              ) : null}
            </div>
          ))}
          {holidays.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No holidays added yet.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
