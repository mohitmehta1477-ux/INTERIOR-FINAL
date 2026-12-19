import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toText } from "@/lib/checked";
import { socialConnectApi, type SocialApp } from "@/lib/crm/social";
import { field } from "./shared";

const PROVIDERS: Record<string, { title: string; uses: string; idLabel: string; secretLabel: string; where: string }> = {
  google: { title: "Google app", uses: "YouTube", idLabel: "Client ID", secretLabel: "Client secret", where: "Google Cloud Console → APIs & Services → Credentials → your OAuth client → Authorised redirect URIs" },
  meta: { title: "Meta app", uses: "Facebook and Instagram", idLabel: "App ID", secretLabel: "App secret", where: "Meta for Developers → your app → Facebook Login → Settings → Valid OAuth Redirect URIs" },
};

const copy = (text: string) => { navigator.clipboard.writeText(text).then(() => toast.success("Address copied"), () => toast.error("Copy the address by hand.")); };

/** Super Admin: the company's own Google and Meta app, saved once. The secret is sealed on the server and never shown again. */
export function ConnectAppSettings({ apps, ready }: { apps: SocialApp[]; ready: boolean }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: socialConnectApi.saveApp,
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["social-apps"] }); toast.success("App settings saved securely"); },
    onError: (error) => toast.error(error.message),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {apps.map((app) => {
        const text = PROVIDERS[app.provider];
        if (!text) return null;
        return (
          <form
            key={app.provider}
            aria-label={`${text.title} settings`}
            className="grid content-start gap-3 rounded-lg border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              const target = e.currentTarget;
              const form = new FormData(target);
              save.mutate({ provider: app.provider, clientId: toText(form.get("clientId") ?? "").trim(), clientSecret: toText(form.get("clientSecret") ?? "").trim() }, { onSuccess: () => target.reset() });
            }}
          >
            <div>
              <h4 className="font-medium">{text.title} <span className="font-normal text-muted-foreground">· for {text.uses}</span></h4>
              <p className="text-xs text-muted-foreground">{app.clientId ? `Saved ${app.savedAt ? new Date(app.savedAt).toLocaleString() : ""}. Enter both values again to replace them.` : "Not saved yet."}</p>
            </div>
            <label className={field}>{text.idLabel}<Input key={app.clientId ?? ""} name="clientId" required minLength={3} maxLength={300} autoComplete="off" defaultValue={app.clientId ?? ""} /></label>
            <label className={field}>{text.secretLabel}<Input name="clientSecret" type="password" required minLength={6} maxLength={2000} autoComplete="off" placeholder={app.clientId ? "Saved — hidden" : ""} /></label>
            <div className="grid gap-1 text-sm">
              <span className="font-medium">Return address to register</span>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <code className="break-all rounded-md bg-muted px-2 py-2 text-xs">{app.redirectUri}</code>
                <Button type="button" variant="outline" size="sm" onClick={() => copy(app.redirectUri)}>Copy</Button>
              </div>
              <span className="text-xs text-muted-foreground">Add it exactly as shown under {text.where}.</span>
            </div>
            <div><Button disabled={save.isPending || !ready}>{save.isPending ? "Saving…" : `Save ${text.title}`}</Button></div>
          </form>
        );
      })}
    </div>
  );
}
