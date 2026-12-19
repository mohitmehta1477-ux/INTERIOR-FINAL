import { LOGO_URL } from "@/lib/brand";
import { LegalLinks } from "@/components/legal/LegalPage";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { hostingerLanding } from "@/lib/crm/landing";
import { isHostingerBackend } from "@/lib/crm/backend";
import { announceNewEmployee } from "@/lib/onboarding.functions";
import { supabase } from "@/integrations/supabase/client";
import { requestHostingerPasswordReset } from "@/lib/crm/adapter.hostinger";



export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Sign in — Interior Home Expert CRM" },
      { name: "description", content: "Sign in to your Interior Home Expert CRM studio account." },
      { property: "og:title", content: "Sign in — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Sign in to your Interior Home Expert CRM studio account.",
      },
    ],
  }),
  component: AuthPage,
});

const landingFor = async () => {
  const me = await db.getCurrentUser();
  const roles = me?.roles ?? [];
  if (isHostingerBackend) return hostingerLanding(roles, me?.socialMedia ?? false);
  if (roles.includes("vendor") && roles.every((r) => r === "vendor")) return "/vendors";
  const staff = roles.some((r) => r !== "customer");
  if (!staff) return "/portal";
  return "/dashboard";
};

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [company, setCompany] = useState("");
  const [loading, setLoading] = useState(false);
  const [setupDone, setSetupDone] = useState<boolean | null>(null);
  const [connectionError, setConnectionError] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);


  useEffect(() => {
    Promise.resolve().then(() => db.superAdminExists())
      .then(setSetupDone)
      .catch(() => setSetupDone(true));
  }, []);






  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => db.getCurrentUserId()).then(async (id) => {
      if (id && active) await navigate({ to: await landingFor() });
    }).catch(() => {
      if (active) setConnectionError(true);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const { needsEmailConfirmation } = await db.signUp({
          email,
          password,
          fullName,
          company,
        });
        // Welcome email + heads-up to the admins (never blocks sign-up).
        void announceNewEmployee({ data: { email } }).catch(() => {});
        if (needsEmailConfirmation) {

          toast.success("Check your email to confirm your account.");
          setMode("signin");
        } else {
          void navigate({ to: await landingFor() });
        }
      } else {
        await db.signIn({ email, password });
        void navigate({ to: await landingFor() });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  async function onForgot(e: React.FormEvent) {
    e.preventDefault();
    setResetLoading(true);
    try {
      if (isHostingerBackend) {
        await requestHostingerPasswordReset(resetEmail.trim());
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(resetEmail.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
      }
      toast.success("If this email has an account, a reset link has been sent. Check your inbox and spam folder.");
      setForgotOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reset link");
    } finally {
      setResetLoading(false);
    }
  }


  return (
    <main className="login-page grid min-h-screen lg:grid-cols-2">
      <section className="login-art relative hidden lg:block" aria-hidden>
        <img src="/login-interior.jpg" alt="" width={1000} height={1333} fetchPriority="high" className="absolute inset-0 size-full object-cover" />
        <div className="login-art-shade absolute inset-0" />
        <div className="absolute inset-x-0 bottom-0 p-12">
          <div className="login-rule" />
          <p className="login-serif login-art-title mt-6">Spaces crafted with care, managed with precision.</p>
          <p className="login-art-note mt-4">Interior Home Expert · Quality Matters</p>
        </div>
      </section>
      <section className="flex flex-col items-center justify-center px-6 py-12 sm:px-10">
      <Link to="/" className="relative flex items-center gap-3">
        <img src={LOGO_URL} alt="Interior Home Expert" className="h-14 w-auto max-w-[260px] object-contain" />
      </Link>
      <div className="relative mt-8 w-full max-w-sm">
        <div className="login-rule" />
        <p className="eyebrow login-gold mt-6">{mode === "signin" ? "Studio access" : "First account"}</p>
        <h1 className="login-serif mt-2 text-4xl">
          {mode === "signin" ? "Welcome back" : "Create the super admin"}
        </h1>
        <p className="text-muted-foreground mt-2.5 text-sm leading-relaxed">
          {mode === "signin"
            ? "Sign in to your lead desk."
            : "This first account becomes the super admin who manages everyone else."}
        </p>

        {connectionError && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            The account service could not be reached. Check this deployment's connection settings and reload the page.
          </p>
        )}
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          {mode === "signup" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="fullName">Your name</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company">Studio name</Label>
                <Input
                  id="company"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>
            </>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
          </div>
          {mode === "signin" && (
            <div className="-mt-1 text-right">
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="text-primary text-xs font-medium hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
          <Button type="submit" size="lg" className="h-12 w-full text-[0.9375rem] font-semibold" disabled={loading}>
            {loading ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
          </Button>
        </form>

        {forgotOpen && (
          <form onSubmit={onForgot} className="border-border mt-6 space-y-3 border-t pt-5">
            <p className="text-sm font-medium">Reset your password</p>
            <p className="text-muted-foreground text-xs">
              Enter your account email. We'll send you a link to set a new password{isHostingerBackend ? " (valid for 60 minutes)" : ""}.
            </p>
            <Input
              type="email"
              placeholder="you@company.com"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              required
            />
            <div className="flex gap-2">
              <Button type="submit" className="flex-1" disabled={resetLoading}>
                {resetLoading ? "Sending…" : "Send reset link"}
              </Button>
              <Button type="button" variant="outline" onClick={() => setForgotOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {setupDone === false && (
          <button
            type="button"
            onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
            className="text-muted-foreground hover:text-foreground mt-5 w-full text-center text-sm transition-colors"
          >
            {mode === "signin"
              ? "New here? Create an account"
              : "Already have an account? Sign in"}
          </button>
        )}
        {setupDone !== false && (
          <p className="text-muted-foreground mt-5 text-center text-xs">
            Accounts are created by your super admin in Settings.
          </p>
        )}
      </div>
      <LegalLinks className="mt-10" />
      </section>
    </main>
  );
}

