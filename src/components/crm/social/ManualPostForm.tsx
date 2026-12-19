import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { platformName } from "./publish-text";

const field = "grid gap-1 text-sm font-medium";

/**
 * Optional fallback, closed by default: content that was published outside the CRM is recorded with its real link,
 * one link per ticked platform. Normal publishing goes through the form above, which posts by itself.
 */
export function ExternalPostForm({ platforms, busy, onRecord }: { platforms: string[]; busy: boolean; onRecord: (platforms: string[], urls: Record<string, string>) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const chosen = picked.filter((name) => platforms.includes(name));
  const linkOf = (name: string) => (links[name] ?? "").trim();
  const ready = chosen.length > 0 && chosen.every((name) => linkOf(name).startsWith("https://"));
  if (platforms.length === 0) return null;
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Already published outside the CRM? Record its link (optional)</summary>
      <div className="mt-3 grid gap-3">
        <p className="text-xs text-muted-foreground">Only for a post that someone put on the platform by hand. The CRM does not post anything from here.</p>
        <fieldset className="grid gap-1">
          <legend className="font-medium">Published on</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {platforms.map((name) => (
              <label key={name} className="flex items-center gap-2 font-normal">
                <input type="checkbox" checked={chosen.includes(name)} onChange={(e) => setPicked(e.target.checked ? [...chosen, name] : chosen.filter((item) => item !== name))} />
                {platformName(name)}
              </label>
            ))}
          </div>
        </fieldset>
        {chosen.map((name) => (
          <label key={name} className={field}>
            {platformName(name)} post link
            <Input type="url" placeholder="https://" value={links[name] ?? ""} onChange={(e) => setLinks({ ...links, [name]: e.target.value })} />
          </label>
        ))}
        <div>
          <Button type="button" variant="outline" disabled={busy || !ready} onClick={() => onRecord(chosen, Object.fromEntries(chosen.map((name) => [name, linkOf(name)])))}>
            {chosen.length > 1 ? "Record published links" : "Record published link"}
          </Button>
        </div>
      </div>
    </details>
  );
}
