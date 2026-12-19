import { Check, Copy, ExternalLink, Link2, Mail, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Shareable public enquiry-form link for the sales team.
 * The URL is built from the current origin so it works on preview,
 * the published site and a custom domain alike.
 */
export function EnquiryShareCard() {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setUrl(`${window.location.origin}/enquiry`);
  }, []);

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Enquiry form link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy — select the link and copy manually.");
    }
  }

  const message = `Hi! Please fill our interior design enquiry form so our team can share a free consultation and quotation: ${url}`;

  return (
    <section className="border-border bg-card/60 mt-6 rounded-xl border p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="bg-secondary text-foreground flex size-9 shrink-0 items-center justify-center rounded-lg">
            <Link2 className="size-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold">Share the enquiry form</h2>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Anyone with this link can submit an enquiry — no login needed. Every
              submission lands here with its own Lead ID.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Public enquiry form link"
          className="font-mono text-xs sm:text-sm"
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={copy} className="shrink-0">
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy link"}
          </Button>
          <Button asChild variant="outline" className="shrink-0">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle className="size-4" /> WhatsApp
            </a>
          </Button>
          <Button asChild variant="outline" className="shrink-0">
            <a
              href={`mailto:?subject=${encodeURIComponent("Interior design enquiry form")}&body=${encodeURIComponent(message)}`}
            >
              <Mail className="size-4" /> Email
            </a>
          </Button>
          <Button asChild variant="ghost" className="shrink-0">
            <a href="/enquiry" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-4" /> Preview
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}
