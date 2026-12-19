import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOGO_URL } from "@/lib/brand";
import { setupHostingerSuperAdmin } from "@/lib/crm/adapter.hostinger";
import { isHostingerBackend } from "@/lib/crm/backend";

export const Route = createFileRoute("/hostinger-setup")({
  head: () => ({
    meta: [
      { title: "Super Admin login setup — Interior Home Expert CRM" },
      { name: "description", content: "One-time Super Admin login setup for the Hostinger CRM server." },
      { property: "og:title", content: "Super Admin login setup — Interior Home Expert CRM" },
      { property: "og:description", content: "One-time Super Admin login setup for the Hostinger CRM server." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: HostingerSetup,
});

function HostingerSetup() {
  const navigate = useNavigate();
  const [setupToken, setSetupToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("Passwords must match.");
      return;
    }
    setLoading(true);
    try {
      await setupHostingerSuperAdmin({ setupToken: setupToken.trim(), email: email.trim(), password });
      toast.success("Super Admin login is ready. Please sign in.");
      void navigate({ to: "/" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Setup failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-14">
      <img src={LOGO_URL} alt="Interior Home Expert" className="h-12 w-auto max-w-[260px] object-contain" />
      <div className="panel shadow-float mt-8 w-full max-w-sm p-8">
        <p className="eyebrow">One-time setup</p>
        <h1 className="text-title mt-2">Super Admin login</h1>
        {!isHostingerBackend ? (
          <p className="text-muted-foreground mt-3 text-sm">
            This page is available only on the Hostinger server.{" "}
            <Link to="/" className="text-primary underline">
              Sign in
            </Link>
          </p>
        ) : (
          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <p className="text-muted-foreground text-sm">
              Enter the setup code from Hostinger settings and your Super Admin email.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="setup-code">Setup code</Label>
              <Input id="setup-code" type="password" value={setupToken} onChange={(e) => setSetupToken(e.target.value)} required autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setup-email">Super Admin email</Label>
              <Input id="setup-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setup-password">New password</Label>
              <Input id="setup-password" type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setup-confirm">Confirm password</Label>
              <Input id="setup-confirm" type="password" minLength={6} value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Please wait…" : "Set up login"}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
