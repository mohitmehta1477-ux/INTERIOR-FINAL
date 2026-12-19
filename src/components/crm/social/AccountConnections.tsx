import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { socialConnectApi, socialPublishingApi, type SocialAccount, type SocialAccounts, type SocialConnectionTest } from "@/lib/crm/social";
import { ConnectAppSettings } from "./ConnectAppSettings";
import { connectResultText, failureText, platformName } from "./publish-text";

const PLATFORMS = [
  { platform: "youtube", provider: "google", button: "Connect with Google", picks: "YouTube channel" },
  { platform: "facebook", provider: "meta", button: "Connect with Facebook", picks: "Facebook Page" },
  { platform: "instagram", provider: "meta", button: "Connect with Facebook / Instagram", picks: "Instagram account" },
] as const;
const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "");

function statusOf(account: SocialAccount | undefined) {
  if (!account) return { label: "Not connected", variant: "outline" as const };
  if (account.needsReconnect) return { label: "Reconnect needed", variant: "destructive" as const };
  if (account.method === "manual") return { label: "Set up by hand", variant: "secondary" as const };
  return { label: "Connected", variant: "default" as const };
}

/** Super Admin: connect, reconnect, disconnect and test the company's YouTube, Facebook and Instagram accounts. */
export function AccountConnections({ accounts, connect, result, onHandled }: { accounts: SocialAccounts | undefined; connect: string; result: string; onHandled: () => void }) {
  const qc = useQueryClient();
  const apps = useQuery({ queryKey: ["social-apps"], queryFn: socialConnectApi.apps });
  const [tests, setTests] = useState<Record<string, SocialConnectionTest>>({});
  const [leaving, setLeaving] = useState<string | null>(null);
  const [showApps, setShowApps] = useState(false);
  const [extra,setExtra]=useState(false);
  const choosing = result === "choose" && PLATFORMS.some((p) => p.platform === connect) ? connect : "";
  const options = useQuery({ queryKey: ["social-connect-options", choosing], queryFn: () => socialConnectApi.options(choosing), enabled: choosing !== "" });
  const reload = async () => {
    await qc.invalidateQueries({ queryKey: ["social-accounts"] });
    await qc.invalidateQueries({ queryKey: ["social-publishing"] });
    await qc.invalidateQueries({ queryKey: ["social-reports"] });
  };
  const start = useMutation({
    mutationFn: socialConnectApi.start,
    // The whole page goes to the provider's sign-in; the provider sends it back to this screen.
    onSuccess: ({ url }) => { window.location.assign(url); },
    onError: (error) => toast.error(error.message),
  });
  const choose = useMutation({
    mutationFn: socialConnectApi.choose,
    onSuccess: async (saved, input) => { await reload(); toast.success(`${platformName(input.platform)} connected to ${saved.accountName}`); onHandled(); },
    onError: (error) => toast.error(error.message),
  });
  const disconnect = useMutation({
    mutationFn: socialConnectApi.disconnect,
    onSuccess: async (done, platform) => {
      setLeaving(null);
      setTests((previous) => Object.fromEntries(Object.entries(previous).filter(([name]) => name !== platform)));
      await reload();
      toast.success(done.revoked ? `${platformName(platform)} disconnected and its access withdrawn` : `${platformName(platform)} disconnected`);
    },
    onError: (error) => toast.error(error.message),
  });
  const test = useMutation({
    mutationFn: socialPublishingApi.test,
    onSuccess: async (outcome, platform) => { setTests((previous) => ({ ...previous, [platform]: outcome })); await qc.invalidateQueries({ queryKey: ["social-accounts"] }); },
    onError: (error) => toast.error(error.message),
  });

  const ready = apps.data?.encryptionReady ?? false;
  const appSaved = (provider: string) => Boolean(apps.data?.apps.find((app) => app.provider === provider)?.clientId);
  const missingApps = apps.data ? !appSaved("google") || !appSaved("meta") : false;
  const notice = choosing ? "" : connectResultText(result);
  const busy = start.isPending || disconnect.isPending || choose.isPending;

  return (
    <section className="grid gap-4 rounded-xl border p-5" aria-label="Account connections">
      <div>
        <h2 className="font-semibold">Connected accounts</h2>
        <p className="text-sm text-muted-foreground">
          Sign in at Google or Facebook once and choose the channel, Page or Instagram account the CRM should post to. Passwords are never
          entered here, and access is stored sealed on your server.
        </p>
      </div>
      {apps.isError && <p role="alert" className="text-sm text-destructive">{apps.error.message}</p>}
      {apps.data && !ready && <p role="alert" className="text-sm text-destructive">Set SOCIAL_CREDENTIALS_KEY on Hostinger (64 hexadecimal characters) before connecting an account.</p>}
      {notice && (
        <div role="alert" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p><span className="font-medium">{platformName(connect)} was not connected.</span> {notice}</p>
          <Button type="button" variant="ghost" size="sm" onClick={onHandled}>Dismiss</Button>
        </div>
      )}
      <ul className="grid gap-3">
        {PLATFORMS.map(({ platform, provider, button }) => {
          const account = accounts?.accounts.find((item) => item.platform === platform);
          const status = statusOf(account);
          const outcome = tests[platform];
          return (
            <li key={platform} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start" aria-label={platformName(platform)}>
              <div className="min-w-0 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2 font-medium">{platformName(platform)} <Badge variant={status.variant}>{status.label}</Badge></div>
                {account ? (
                  <>
                    <p className="truncate">{account.accountName ?? account.accountId}{account.accountName ? <span className="text-muted-foreground"> · {account.accountId}</span> : null}</p>
                    <p className="text-xs text-muted-foreground">
                      {account.method === "oauth" ? `Connected ${when(account.connectedAt)}` : `Saved ${when(account.updated_at)}`}
                      {account.tokenExpiresAt ? ` · sign-in renews itself, valid until ${new Date(account.tokenExpiresAt).toLocaleDateString()}` : ""}
                      {account.lastSyncAt ? ` · last contact ${when(account.lastSyncAt)}` : " · not contacted yet"}
                    </p>
                    {account.needsReconnect && <p className="text-xs text-destructive">The platform no longer accepts this sign-in. Press Reconnect; queued posts wait until then.</p>}
                    {!account.needsReconnect && account.lastError && <p className="text-xs text-destructive">Last problem: {failureText(account.lastError)}</p>}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{appSaved(provider) ? "Press Connect and sign in with the account that manages it." : "Save the app settings below first."}</p>
                )}
                {outcome?.ok && <p className="text-xs text-primary">Test passed: reached {outcome.name || "the account"}.</p>}
                {outcome && !outcome.ok && <p className="text-xs text-destructive">Test failed: {failureText(outcome.reason) || "the platform could not be reached."}</p>}
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <Button type="button" size="sm" variant={account && !account.needsReconnect ? "outline" : "default"} disabled={busy || !ready || !appSaved(provider)} onClick={() => start.mutate(platform)}>
                  {account ? "Reconnect" : button}
                </Button>
                {account && <Button type="button" size="sm" variant="outline" disabled={test.isPending} onClick={() => test.mutate(platform)}>{test.isPending && test.variables === platform ? "Testing…" : "Test"}</Button>}
                {account && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setLeaving(platform)}>Disconnect</Button>}
              </div>
            </li>
          );
        })}
      </ul>
      {apps.data && (
        <div className="grid gap-3 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold">App settings</h3>
              <p className="text-sm text-muted-foreground">Your own Google and Meta app, saved once. Connect uses them to open the sign-in.</p>
            </div>
            {!missingApps && <Button type="button" variant="outline" size="sm" onClick={() => setShowApps((open) => !open)}>{showApps ? "Hide" : "Change"}</Button>}
          </div>
          {(missingApps || showApps) && <ConnectAppSettings apps={apps.data.apps} ready={ready} />}
        </div>
      )}

      <Dialog open={choosing !== ""} onOpenChange={(open) => { if (!open) onHandled(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choose the {PLATFORMS.find((p) => p.platform === choosing)?.picks ?? "account"}</DialogTitle>
            <DialogDescription>These are the accounts that sign-in manages. Posts for {platformName(choosing)} will go to the one you choose.</DialogDescription>
          </DialogHeader>
          <label><input type="checkbox" checked={extra} onChange={e=>setExtra(e.target.checked)}/> Add another publishing destination instead of replacing the main connected account. Connect the main account first.</label>
          {options.isError && <p role="alert" className="text-sm text-destructive">{options.error.message}</p>}
          {options.data && options.data.options.length === 0 && <p className="text-sm text-muted-foreground">This sign-in has run out. Close this window and press Connect again.</p>}
          <ul className="grid gap-2">
            {options.data?.options.map((option) => (
              <li key={option.id}>
                <Button type="button" variant="outline" className="h-auto w-full justify-start py-3 text-left" disabled={choose.isPending} onClick={() => choose.mutate({ platform: choosing, accountId: option.id,extra })}>
                  <span className="grid min-w-0"><span className="truncate font-medium">{option.name}</span>{option.detail && <span className="truncate text-xs text-muted-foreground">{option.detail}</span>}</span>
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <AlertDialog open={leaving !== null} onOpenChange={(open) => { if (!open) setLeaving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {platformName(leaving ?? "")}?</AlertDialogTitle>
            <AlertDialogDescription>The stored access is deleted and the platform is asked to withdraw it. Posts already queued for {platformName(leaving ?? "")} will not go out until an account is connected again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction disabled={disconnect.isPending} onClick={(e) => { e.preventDefault(); if (leaving) disconnect.mutate(leaving); }}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
