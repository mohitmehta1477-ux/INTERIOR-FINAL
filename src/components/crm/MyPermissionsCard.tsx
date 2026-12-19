import { useMyPermissions } from "@/components/crm/AppShell";
import { activePermissions, expiryLabel, moduleLabel } from "@/lib/crm/permissions";

/**
 * Shows the signed-in person the extra rights their head or a super admin
 * granted them, including anything that is only temporary.
 */
export function MyPermissionsCard() {
  const perms = useMyPermissions();
  const list = activePermissions(perms.data ?? []);
  if (list.length === 0) return null;

  const byModule = new Map<string, typeof list>();
  for (const p of list) {
    byModule.set(p.module, [...(byModule.get(p.module) ?? []), p]);
  }

  return (
    <section className="panel mt-6 p-5 sm:p-6">
      <h2 className="text-section">Access granted to you</h2>
      <p className="text-muted-foreground mt-1 text-sm">
        Extra rights your head or a super admin gave you. Temporary ones end on their own.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[...byModule.entries()].map(([mod, rows]) => (
          <div key={mod} className="hairline rounded-lg border p-4">
            <p className="font-medium">{moduleLabel(mod)}</p>
            <p className="text-muted-foreground mt-1 text-sm capitalize">
              {rows.map((r) => r.action).join(" · ")}
            </p>
            <p className="text-primary mt-1 text-xs">
              {rows.some((r) => r.expires_at)
                ? expiryLabel(rows.find((r) => r.expires_at)!)
                : "Permanent"}
            </p>
            {rows.find((r) => r.note) && (
              <p className="text-muted-foreground mt-1 text-xs">
                {rows.find((r) => r.note)!.note}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
