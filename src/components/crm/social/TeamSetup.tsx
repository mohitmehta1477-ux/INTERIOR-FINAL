import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { socialTeamApi } from "@/lib/crm/social";

/** Super Admin / HR Head: one-time creation of the Social Media team and its seven positions, so HR can onboard its people. */
export function SocialTeamSetup({ enabled }: { enabled: boolean }) {
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: ["social-team"], queryFn: socialTeamApi.read, enabled, retry: false });
  const create = useMutation({
    mutationFn: socialTeamApi.create,
    onSuccess: async (result) => {
      qc.setQueryData(["social-team"], result);
      await qc.invalidateQueries({ queryKey: ["departments"] });
      await qc.invalidateQueries({ queryKey: ["designations"] });
      toast.success(result.created.length ? "Social Media team and positions are ready" : result.linkedNow ? "Social Media team is connected" : "Nothing was missing");
    },
    onError: (error) => toast.error(error.message),
  });
  // People who may not set the team up (anyone but Super Admin and HR Head) see nothing here.
  if (!setup.data) return null;
  const { team, designations, ready } = setup.data;
  const missing = designations.filter((d) => !d.exists);
  return (
    <section className="rounded-xl border bg-card p-5 grid gap-3" aria-label="Social Media team setup">
      <h2 className="font-semibold">Social Media team</h2>
      {ready && team ? (
        <p className="text-sm text-muted-foreground">
          Team “{team.name}” is ready with {team.members} active {team.members === 1 ? "person" : "people"}.{" "}
          {team.headAppointed ? "A Head is appointed." : "No Head is appointed yet — add an employee with the Social Media Head position, then choose them as Head of this team under Teams."}{" "}
          Add its employees with Add employee: choose this team and one of its positions.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {!team
              ? `The team does not exist yet. This creates it with these positions: ${missing.map((d) => d.title).join(", ")}.`
              : missing.length
                ? `Team “${team.name}” exists, but these positions are missing: ${missing.map((d) => d.title).join(", ")}.`
                : `Team “${team.name}” exists but is not connected to the Social Media workspace yet. Press the button once to connect it; until then only the Super Admin can open the workspace.`}{" "}
            No employee login is created or changed.
          </p>
          <div>
            <Button disabled={create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? "Setting up…" : "Set up Social Media team"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
