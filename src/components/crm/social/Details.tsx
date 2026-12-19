import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Detail that is there when needed and out of the way otherwise: closed until the person opens it. */
export function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="panel group">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 text-sm font-semibold">
        <span className="truncate">{title}</span>
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t p-4">{children}</div>
    </details>
  );
}
