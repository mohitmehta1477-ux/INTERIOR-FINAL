import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOGO_URL } from "@/lib/brand";
import { isHostingerBackend } from "@/lib/crm/backend";
import { completeHostingerPasswordReset } from "@/lib/crm/adapter.hostinger";

const TITLE = "Choose a new password — Interior Home Expert";
const DESCRIPTION = "Set a new password for your Interior Home Expert account using your one-time reset link.";

export const Route = createFileRoute("/password-reset/$token")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: PasswordReset,
});

function PasswordReset() {
  const { token } = Route.useParams();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      await completeHostingerPasswordReset(token, password);
      setPassword(""); setConfirm(""); setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-14">
      <img src={LOGO_URL} alt="Interior Home Expert" className="h-12 w-auto max-w-[260px] object-contain" />
      <div className="panel shadow-float mt-8 w-full max-w-sm p-8">
        <h1 className="text-title">Choose a new password</h1>
        {!isHostingerBackend ? (
          <p className="text-muted-foreground mt-3 text-sm">This reset link is only available on the Hostinger CRM.</p>
        ) : done ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm">Your password is updated. You were signed out on other devices for safety.</p>
            <Button asChild className="w-full"><Link to="/">Sign in</Link></Button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reset-password">New password</Label>
              <Input id="reset-password" type="password" autoComplete="new-password" minLength={6} maxLength={1024} required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reset-confirm">Confirm password</Label>
              <Input id="reset-confirm" type="password" autoComplete="new-password" minLength={6} maxLength={1024} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save new password"}</Button>
          </form>
        )}
        {!done && <Link to="/" className="text-muted-foreground mt-5 block text-center text-sm hover:underline">Back to sign in</Link>}
      </div>
    </main>
  );
}
