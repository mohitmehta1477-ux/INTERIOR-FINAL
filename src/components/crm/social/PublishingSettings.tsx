import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { socialPublishingApi, type SocialAccounts } from "@/lib/crm/social";

/** Super Admin: the on/off switch for automatic posting. Connection checks live in AccountConnections. */
export function PublishingSettings({ accounts }: { accounts: SocialAccounts }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: socialPublishingApi.setEnabled,
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: ["social-accounts"] });
      await qc.invalidateQueries({ queryKey: ["social-publishing"] });
      toast.success(saved.enabled ? "Automatic posting is on" : "Automatic posting is off");
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <section className="grid gap-4 border-t pt-4" aria-label="Automatic posting settings">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Automatic posting is {accounts.publishingEnabled ? "on" : "off"}</h3>
          <p className="text-sm text-muted-foreground">
            When on, managers can queue approved work and the CRM posts it at the chosen time. A post whose result is unclear is never
            sent twice; the manager is asked to check it.
          </p>
        </div>
        <Button
          type="button"
          variant={accounts.publishingEnabled ? "outline" : "default"}
          disabled={toggle.isPending || (!accounts.publishingEnabled && !accounts.encryptionReady)}
          onClick={() => toggle.mutate(!accounts.publishingEnabled)}
        >
          {accounts.publishingEnabled ? "Switch off" : "Switch on"}
        </Button>
      </div>
    </section>
  );
}
