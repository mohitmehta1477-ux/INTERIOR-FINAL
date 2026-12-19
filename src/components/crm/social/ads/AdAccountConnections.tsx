import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toText } from "@/lib/checked";
import { adsApi, type AdAccountStatus, type AdProvider } from "@/lib/crm/social-ads";
import { field, onError } from "../shared";
import { AD_PROVIDER_NAMES, adFailureText } from "./ads-text";

const PROVIDERS: { provider: AdProvider; button: string; app: string; needs: string }[] = [
  { provider: "meta", button: "Connect Meta ad account", app: "Meta app", needs: "Your Meta app must have permission to manage ads (ads_management, ads_read, pages_manage_ads, leads_retrieval)." },
  { provider: "google", button: "Connect Google Ads account", app: "Google app", needs: "Switch on the Google Ads API for your Google app in Google Cloud Console, and save the developer token below." },
];
const RESULTS: Record<string, string> = {
  "signed-out": "You were signed out of the CRM. Sign in and press Connect again.",
  expired: "The sign-in ran out. Press Connect again.",
  denied: "The sign-in was cancelled at the provider.",
  failed: "The provider did not complete the sign-in. Check the app settings and try again.",
  "no-refresh": "Google did not give lasting access. Remove the CRM under your Google account's third-party access, then connect again.",
  "no-accounts": "That sign-in has no active ad account. Sign in with the person who manages the ad account.",
  "no-permission": "The provider refused access to ad accounts. For Meta, the app needs permission to manage ads; for Google, the developer token must be approved for live accounts.",
};
const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "");
const providerOf = (connect: string): AdProvider | null => (connect === "meta_ads" ? "meta" : connect === "google_ads" ? "google" : null);

function statusOf(account: AdAccountStatus | null) {
  if (!account) return { label: "Not connected", variant: "outline" as const };
  return account.needsReconnect ? { label: "Reconnect needed", variant: "destructive" as const } : { label: "Connected", variant: "default" as const };
}

/** Super Admin: connect the company's Meta ad accounts and Google Ads accounts, with the same Google and Meta apps as the accounts above. */
export function AdAccountConnections({ connect, result, onHandled }: { connect: string; result: string; onHandled: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ["ads-accounts"], queryFn: adsApi.accounts });
  const returned = providerOf(connect);
  const choosing = returned && result === "choose" ? returned : null;
  const options = useQuery({ queryKey: ["ads-connect-options", choosing], queryFn: () => adsApi.connectOptions(choosing ?? "meta"), enabled: choosing !== null });
  const [leaving, setLeaving] = useState<{ provider: AdProvider; accountId: string; accountName: string } | null>(null);
  const reload = async () => { await qc.invalidateQueries({ queryKey: ["ads-accounts"] }); await qc.invalidateQueries({ queryKey: ["ads-campaigns"] }); await qc.invalidateQueries({ queryKey: ["ads-campaign"] }); };
  const start = useMutation({ mutationFn: adsApi.connectStart, onSuccess: ({ url }) => { window.location.assign(url); }, onError });
  const choose = useMutation({ mutationFn: adsApi.connectChoose, onSuccess: async (saved, input) => { await reload(); toast.success(`${AD_PROVIDER_NAMES[input.provider]} connected to ${saved.accountName}`); onHandled(); }, onError });
  const disconnect = useMutation({ mutationFn: adsApi.disconnect, onSuccess: async (_done, gone) => { setLeaving(null); await reload(); toast.success(`${AD_PROVIDER_NAMES[gone.provider]} account disconnected`); }, onError });
  const saveToken = useMutation({ mutationFn: adsApi.saveToken, onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["ads-accounts"] }); toast.success("Developer token saved securely"); }, onError });
  const data = accounts.data;
  const notice = returned && !choosing ? RESULTS[result] ?? "" : "";
  const busy = start.isPending || choose.isPending || disconnect.isPending;
  return (
    <section className="grid gap-4 rounded-xl border p-5" aria-label="Ad accounts">
      <div>
        <h2 className="font-semibold">Ad accounts</h2>
        <p className="text-sm text-muted-foreground">Connect the ad accounts that approved campaigns are launched from. Several accounts can be connected per platform; campaigns created directly at Meta or Google in a connected account are read in about every half hour with their figures and leads. This uses the Google and Meta apps saved under App settings above and the same return addresses; no extra address needs registering.</p>
      </div>
      {accounts.isError && <p role="alert" className="text-sm text-destructive">{accounts.error.message}</p>}
      {data && !data.ready && <p role="alert" className="text-sm text-destructive">Import the latest all-additive-tables.sql on Hostinger first: the ad tables are not in the database yet.</p>}
      {data?.ready && !data.encryptionReady && <p role="alert" className="text-sm text-destructive">Set SOCIAL_CREDENTIALS_KEY on Hostinger (64 hexadecimal characters) before connecting an ad account.</p>}
      {notice && returned && (
        <div role="alert" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p><span className="font-medium">{AD_PROVIDER_NAMES[returned]} was not connected.</span> {notice}</p>
          <Button type="button" variant="ghost" size="sm" onClick={onHandled}>Dismiss</Button>
        </div>
      )}
      {data?.ready && (
        <ul className="grid gap-3">
          {PROVIDERS.map(({ provider, button, app, needs }) => {
            const entry = data.providers.find((p) => p.provider === provider);
            const list = entry?.accounts ?? (entry?.account ? [entry.account] : []);
            const tokenMissing = provider === "google" && !data.developerTokenSavedAt;
            const blocked = busy || !data.encryptionReady || !entry?.appSaved || tokenMissing;
            return (
              <li key={provider} className="grid gap-3 rounded-lg border p-4" aria-label={AD_PROVIDER_NAMES[provider]}>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                  <div className="min-w-0 space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2 font-medium">{AD_PROVIDER_NAMES[provider]} <Badge variant={list.length ? "default" : "outline"}>{list.length ? `${list.length} account${list.length === 1 ? "" : "s"} connected` : "Not connected"}</Badge></div>
                    {list.length === 0 && <p className="text-xs text-muted-foreground">{!entry?.appSaved ? `Save the ${app} under App settings above first.` : tokenMissing ? "Save the developer token below first." : "Press Connect and sign in with the person who manages the ad account."}</p>}
                    <p className="text-xs text-muted-foreground">{needs}</p>
                  </div>
                  <Button type="button" size="sm" variant={list.length ? "outline" : "default"} disabled={blocked} onClick={() => start.mutate(provider)}>{list.length ? "Connect another account" : button}</Button>
                </div>
                {list.length > 0 && (
                  <ul className="grid gap-2">
                    {list.map((account) => {
                      const status = statusOf(account);
                      return (
                        <li key={account.accountId} className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                          <div className="min-w-0 space-y-1">
                            <p className="flex flex-wrap items-center gap-2"><span className="truncate font-medium">{account.accountName}</span><Badge variant={status.variant}>{status.label}</Badge></p>
                            <p className="truncate text-muted-foreground">ID {account.accountId}{account.currency ? ` · ${account.currency}` : ""}</p>
                            <p className="text-xs text-muted-foreground">Connected {when(account.connectedAt)}{account.tokenExpiresAt ? ` · sign-in renews itself, valid until ${new Date(account.tokenExpiresAt).toLocaleDateString()}` : ""}{account.lastSyncAt ? ` · last contact ${when(account.lastSyncAt)}` : " · not contacted yet"}</p>
                            {account.needsReconnect && <p className="text-xs text-destructive">The platform no longer accepts this sign-in. Press Reconnect and choose this account again; its campaigns cannot be launched, paused or read until then.</p>}
                            {!account.needsReconnect && account.lastError && <p className="text-xs text-destructive">Last problem: {adFailureText(account.lastError)}</p>}
                          </div>
                          <div className="flex flex-wrap gap-2 sm:justify-end">
                            {account.needsReconnect && <Button type="button" size="sm" disabled={blocked} onClick={() => start.mutate(provider)}>Reconnect</Button>}
                            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setLeaving({ provider, accountId: account.accountId, accountName: account.accountName })}>Disconnect</Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {data?.ready && (
        <form
          aria-label="Google Ads developer token"
          className="grid gap-3 border-t pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
          onSubmit={(e) => { e.preventDefault(); const target = e.currentTarget; saveToken.mutate(toText(new FormData(target).get("developerToken") ?? "").trim(), { onSuccess: () => target.reset() }); }}
        >
          <label className={field}>Google Ads developer token
            <Input name="developerToken" type="password" required minLength={10} maxLength={200} autoComplete="off" placeholder={data.developerTokenSavedAt ? "Saved — hidden" : ""} />
            <span className="text-xs font-normal text-muted-foreground">{data.developerTokenSavedAt ? `Saved ${when(data.developerTokenSavedAt)}. Enter a new one to replace it.` : "Not saved yet."} Google issues it after an application: Google Ads manager account → Admin → API Center. Until Google approves it for live accounts, it only works with test accounts.</span>
          </label>
          <Button disabled={saveToken.isPending || !data.encryptionReady}>{saveToken.isPending ? "Saving…" : "Save token"}</Button>
        </form>
      )}

      <Dialog open={choosing !== null} onOpenChange={(open) => { if (!open) onHandled(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choose the ad account</DialogTitle>
            <DialogDescription>These are the ad accounts that sign-in can advertise from. The one you choose is added to the connected accounts; to add another, press Connect another account afterwards.</DialogDescription>
          </DialogHeader>
          {options.isError && <p role="alert" className="text-sm text-destructive">{options.error.message}</p>}
          {options.data && options.data.options.length === 0 && <p className="text-sm text-muted-foreground">This sign-in has run out. Close this window and press Connect again.</p>}
          <ul className="grid gap-2">
            {options.data?.options.map((option) => (
              <li key={option.id}>
                <Button type="button" variant="outline" className="h-auto w-full justify-start py-3 text-left" disabled={choose.isPending} onClick={() => { if (choosing) choose.mutate({ provider: choosing, accountId: option.id }); }}>
                  <span className="grid min-w-0"><span className="truncate font-medium">{option.name}</span><span className="truncate text-xs text-muted-foreground">{option.detail}</span></span>
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <AlertDialog open={leaving !== null} onOpenChange={(open) => { if (!open) setLeaving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {leaving?.accountName ?? ""}?</AlertDialogTitle>
            <AlertDialogDescription>The stored access to this account is deleted; other connected accounts stay. Campaigns already running in it keep running and spending at the platform, and the CRM can no longer pause them: pause them first if they should stop.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction disabled={disconnect.isPending} onClick={(e) => { e.preventDefault(); if (leaving) disconnect.mutate({ provider: leaving.provider, accountId: leaving.accountId }); }}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
