import type { SocialBoard, SocialTask } from "@/lib/crm/social";
import { workDone } from "./shared";
import { PerformancePanel } from "./PerformancePanel";
import { SocialTeamSetup } from "./TeamSetup";
import { TaskGrid } from "./TaskGrid";
import { TeamTracker } from "./TeamTracker";
import { socialLevel, type SocialLevel } from "./sections";

const TITLES: Record<SocialLevel, string> = { employee: "My dashboard", manager: "Manager dashboard", head: "Head dashboard", superAdmin: "Super Admin dashboard" };

/** Each level's own dashboard: an employee sees their work and score, a Manager the review queue and the team,
 * the Head also what was forwarded and every score, the Super Admin also the team setup. */
export function SocialDashboard({ board, now, onOpen }: { board: SocialBoard; now: number; onOpen: (task: SocialTask) => void }) {
  const level = socialLevel({ superAdmin: board.isSuperAdmin, head: board.isHead, manager: board.canManage });
  const stage = (stages: string[]) => board.tasks.filter((t) => stages.includes(t.status));
  const mine = board.tasks.filter((t) => t.assignee_id === board.userId && !workDone(t.status));
  return (
    <div className="grid gap-6" aria-label={TITLES[level]}>
      <h3 className="text-lg font-semibold">{TITLES[level]}</h3>
      {level === "superAdmin" && <SocialTeamSetup enabled />}
      {board.isHead && (
        <section className="grid gap-2" aria-label="Forwarded to the Head">
          <h4 className="font-semibold">Forwarded to the Head</h4>
          <TaskGrid tasks={stage(["head_review"])} onOpen={onOpen} empty="Nothing has been forwarded to the Head." />
        </section>
      )}
      {board.canManage && (
        <section className="grid gap-2" aria-label="Waiting for review">
          <h4 className="font-semibold">Waiting for review</h4>
          <TaskGrid tasks={stage(["submitted", "under_review"])} onOpen={onOpen} empty="Nothing is waiting for review." />
        </section>
      )}
      {level === "employee" && (
        <>
          <section className="grid gap-2" aria-label="Needs my revision">
            <h4 className="font-semibold">Needs my revision</h4>
            <TaskGrid tasks={mine.filter((t) => t.status === "revision_required")} onOpen={onOpen} empty="No revision is pending." />
          </section>
          <section className="grid gap-2" aria-label="My open work">
            <h4 className="font-semibold">My open work</h4>
            <TaskGrid tasks={mine.filter((t) => t.status !== "revision_required")} onOpen={onOpen} empty="You have no open work." />
          </section>
        </>
      )}
      {level === "manager" && <TeamTracker board={board} now={now} onOpen={onOpen} />}
      {board.isHead && <TeamTracker board={board} now={now} onOpen={onOpen} />}
      {(level === "employee" || board.isHead) && <PerformancePanel board={board} />}
    </div>
  );
}
