import type { SocialPerson } from "@/lib/crm/social";

const ROLES: [string, string][] = [
  ["Social Media Head", "Overall strategy, final approval (optional), performance and reporting"],
  ["Social Media Manager", "Assigns work, sets timelines and targets, reviews, approves, publishes, tracks team performance"],
  ["Marketing work", "Campaign creatives, ad videos, promotional content"],
  ["Social Media work", "Daily content, reels, posts, channel management, scheduling"],
  ["Team members", "Create videos and graphics as briefed, submit on time, take revisions"],
];

/** The department as HRMS has it: who holds which position, and what each role is responsible for. */
export function TeamStructure({ people }: { people: SocialPerson[] }) {
  const positions = [...new Set(people.map((p) => p.designation || "No position set"))].toSorted();
  return (
    <div className="grid gap-6">
      <section className="grid gap-2" aria-label="Roles and responsibilities">
        <h3 className="font-semibold">Roles & responsibilities</h3>
        <dl className="grid gap-2">
          {ROLES.map(([role, duty]) => <div key={role} className="grid gap-1 rounded-xl border bg-card p-4 sm:grid-cols-[14rem_minmax(0,1fr)]"><dt className="font-medium">{role}</dt><dd className="text-sm text-muted-foreground">{duty}</dd></div>)}
        </dl>
      </section>
      <section className="grid gap-2" aria-label="People by position">
        <h3 className="font-semibold">People by position</h3>
        {!people.length && <p className="rounded-xl border p-6 text-sm text-muted-foreground">No one is onboarded into this team yet. HR adds them from Add employee.</p>}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {positions.map((position) => (
            <article key={position} className="min-w-0 rounded-xl border bg-card p-4">
              <h4 className="truncate font-medium">{position}</h4>
              <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">{people.filter((p) => (p.designation || "No position set") === position).map((p) => <li key={p.id} className="truncate">{p.name}</li>)}</ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
