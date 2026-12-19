import type { SocialBoard, SocialScore } from "@/lib/crm/social";

const PARTS: { key: keyof SocialScore; title: string; max: number }[] = [
  { key: "completion", title: "Task completion", max: 30 },
  { key: "onTime", title: "On time", max: 25 },
  { key: "quality", title: "Quality rating", max: 25 },
  { key: "firstApproval", title: "First approval", max: 10 },
  { key: "target", title: "Target", max: 10 },
];

/** The weighted score (30 / 25 / 25 / 10 / 10): the whole team and each employee for Head and Manager, their own for an employee. */
export function PerformancePanel({ board }: { board: SocialBoard }) {
  return (
    <div className="grid gap-4">
      <section className="rounded-xl border p-5">
        <h3 className="font-semibold">{board.canManage ? "Team score" : "My score"} · {board.performance.total}/100</h3>
        <p className="mt-2 text-xs text-muted-foreground">Latest 200 visible tasks. Quality rated 1–5; targets count approved delivered units.</p>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-5">
          {PARTS.map((p) => <div key={p.key}><dt className="text-sm">{p.title}</dt><dd className="font-semibold">{board.performance[p.key]}/{p.max}</dd></div>)}
        </dl>
      </section>
      {board.canManage && (
        <section className="grid gap-2" aria-label="Score per employee">
          <h3 className="font-semibold">Score per employee</h3>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[40rem] text-sm">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 font-medium">Employee</th>{PARTS.map((p) => <th key={p.key} className="p-3 font-medium">{p.title} /{p.max}</th>)}<th className="p-3 font-medium">Total /100</th></tr></thead>
              <tbody>{board.employeePerformance.map((e) => <tr key={e.id} className="border-b last:border-0"><th scope="row" className="p-3 text-left font-medium">{e.name}</th>{PARTS.map((p) => <td key={p.key} className="p-3">{e[p.key]}</td>)}<td className="p-3 font-semibold">{e.total}</td></tr>)}</tbody>
            </table>
          </div>
          {!board.employeePerformance.length && <p className="text-sm text-muted-foreground">No work assigned yet.</p>}
        </section>
      )}
    </div>
  );
}
