import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/crm/db";
import {
  monthLabel,
} from "@/lib/crm/hrms";
import { field, card, useEmployees, nameOf } from "./shared";

export function ReviewTab({ manage, period }: { manage: boolean; period: string }) {
  const qc = useQueryClient();
  const employees = useEmployees();
  const reviews = useQuery({
    queryKey: ["reviews", period],
    queryFn: () => db.listReviews(period),
  });
  const [userId, setUserId] = useState("");
  const [rating, setRating] = useState("4");
  const [goals, setGoals] = useState("");
  const [strengths, setStrengths] = useState("");
  const [improvements, setImprovements] = useState("");
  const [comments, setComments] = useState("");

  const save = useMutation({
    mutationFn: () =>
      db.saveReview({
        user_id: userId,
        period_month: period,
        rating: Number(rating),
        goals_met: goals ? Number(goals) : null,
        strengths: strengths || null,
        improvements: improvements || null,
        comments: comments || null,
      }),
    onSuccess: () => {
      toast.success("Review saved");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      {manage ? (
        <section className={card}>
          <h2 className="text-section">Review for {monthLabel(period)}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-xs">Employee</Label>
              <select
                className={field}
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
              >
                <option value="">Select…</option>
                {(employees.data ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name || e.email}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Rating (0-5)</Label>
              <Input
                type="number"
                min="0"
                max="5"
                step="0.5"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Goals met (%)</Label>
              <Input
                type="number"
                value={goals}
                onChange={(e) => setGoals(e.target.value)}
              />
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-xs">Strengths</Label>
              <Textarea
                value={strengths}
                onChange={(e) => setStrengths(e.target.value)}
                rows={2}
              />
            </div>
            <div>
              <Label className="text-xs">Improvements</Label>
              <Textarea
                value={improvements}
                onChange={(e) => setImprovements(e.target.value)}
                rows={2}
              />
            </div>
            <div>
              <Label className="text-xs">Comments</Label>
              <Textarea
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                rows={2}
              />
            </div>
          </div>
          <Button
            className="mt-4"
            disabled={!userId || save.isPending}
            onClick={() => save.mutate()}
          >
            Save review
          </Button>
        </section>
      ) : null}

      <section className={card}>
        <h2 className="text-section">Reviews — {monthLabel(period)}</h2>
        <div className="mt-4 space-y-2">
          {(reviews.data ?? []).map((r) => (
            <div key={r.id} className="hairline bg-secondary/25 hover:bg-secondary/55 transition-colors rounded-lg border px-3.5 py-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium">{nameOf(employees.data, r.user_id)}</span>
                <span>
                  {r.rating}/5 · {r.goals_met ?? 0}% goals
                </span>
              </div>
              <p className="text-muted-foreground mt-1 text-xs">
                {[r.strengths, r.improvements, r.comments].filter(Boolean).join(" · ") || "—"}
              </p>
            </div>
          ))}
          {reviews.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No reviews for this month.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}

/* ---------------- Hierarchy ---------------- */
