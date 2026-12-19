import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { BRAND_NAME, LEGAL_UPDATED, LOGO_URL } from "@/lib/brand";

/** Small footer shared by the sign-in page and the public legal pages. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Legal" className={`text-muted-foreground flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs ${className}`}>
      <Link to="/privacy-policy" className="hover:text-foreground underline-offset-4 hover:underline">
        Privacy Policy
      </Link>
      <span aria-hidden>·</span>
      <Link to="/terms-of-service" className="hover:text-foreground underline-offset-4 hover:underline">
        Terms of Service
      </Link>
    </nav>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="login-serif text-2xl">{title}</h2>
      <div className="text-foreground/85 mt-3 space-y-3 text-[0.9375rem] leading-relaxed [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

/** A link that leaves the CRM. */
export function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function LegalPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <main className="login-page min-h-screen">
      <div className="mx-auto w-full max-w-3xl px-6 py-10 sm:px-10 sm:py-14">
        <header>
          <Link to="/" className="inline-flex items-center" aria-label={`${BRAND_NAME} CRM sign in`}>
            <img src={LOGO_URL} alt={BRAND_NAME} className="h-12 w-auto max-w-[220px] object-contain" />
          </Link>
          <div className="login-rule mt-8" />
          <p className="eyebrow login-gold mt-6">{BRAND_NAME} CRM</p>
          <h1 className="login-serif mt-2 text-4xl sm:text-5xl">{title}</h1>
          <p className="text-muted-foreground mt-3 text-sm">Last updated: {LEGAL_UPDATED}</p>
          <div className="text-foreground/85 mt-6 space-y-3 text-[0.9375rem] leading-relaxed">{intro}</div>
        </header>
        {children}
        <footer className="border-border mt-14 border-t pt-6">
          <LegalLinks />
          <p className="text-muted-foreground mt-3 text-center text-xs">
            <Link to="/" className="hover:text-foreground underline-offset-4 hover:underline">
              Back to sign in
            </Link>
          </p>
        </footer>
      </div>
    </main>
  );
}
