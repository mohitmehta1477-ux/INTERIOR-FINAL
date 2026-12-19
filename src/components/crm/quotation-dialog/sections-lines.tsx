import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inr, INTERIOR_ITEM_OPTIONS, FRONT_ELEVATION, newLine, lineAmount } from "@/components/crm/quotation-dialog/shared";
import type { QuotationForm } from "@/components/crm/quotation-dialog/use-quotation-form";

/** Manual line items. */
export function ManualLinesSection({ form }: { form: QuotationForm }) {
  const { isSiteSupervision, isConsultation, isInterior, isDrawings, items, move, patch, patchSiteVisit, lines, setLines } = form;
  return (
    <section className="border-border space-y-3 rounded-xl border p-4">
      <div className="flex items-center justify-between">
        <p className="eyebrow">Additional items</p>
        {!isSiteSupervision && !isInterior && !isConsultation && !isDrawings && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setLines((prev) => [...prev, newLine()])}
          >
            <Plus className="mr-1 size-4" /> Add item
          </Button>
        )}
      </div>

      {(isInterior || isDrawings) && (
        <div className="space-y-2">
          {(isDrawings ? [FRONT_ELEVATION] : INTERIOR_ITEM_OPTIONS).map((opt) => {
            const line = lines.find((x) => x.name === opt);
            return (
              <div
                key={opt}
                className="bg-secondary/25 flex items-center gap-3 rounded-lg p-3"
              >
                <input
                  type="checkbox"
                  aria-label={opt}
                  checked={!!line}
                  onChange={(e) =>
                    setLines((prev) =>
                      e.target.checked
                        ? [...prev, { ...newLine(), name: opt }]
                        : prev.filter((x) => x.name !== opt),
                    )
                  }
                  className="size-4"
                />
                <span className="text-sm font-medium">{opt}</span>
                {isInterior && line && (
                  <span className="numeral ml-auto text-sm font-semibold">
                    {inr(items.find((item) => item.name === opt)?.amount ?? 0)}
                  </span>
                )}
                {!isInterior && opt === FRONT_ELEVATION && line && (
                  <>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Price ₹"
                      aria-label="Front Elevation price"
                      value={line.rate}
                      onChange={(e) => patch(line.key, "rate", e.target.value)}
                      className="ml-auto w-36"
                    />
                    <span className="text-muted-foreground text-xs whitespace-nowrap">
                      Total {inr(lineAmount(line))}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!isInterior && !isDrawings && lines.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {isSiteSupervision
            ? "No extra items yet — add site visit rows below."
            : "No extra items — the area line above covers the whole scope."}
        </p>
      )}

      {!isInterior && !isDrawings && (
      <ol className="space-y-3">
        {lines.map((l, index) => (
          <li key={l.key} className="bg-secondary/25 space-y-2 rounded-lg p-3">
            {isInterior ? (
              <select
                aria-label="Item name"
                value={l.name}
                onChange={(e) => patch(l.key, "name", e.target.value)}
                className="flex h-11 w-full rounded-lg border border-border bg-card px-3.5 py-1 text-base leading-6 tracking-[-0.002em] shadow-none transition-all duration-300 ease-out hover:border-foreground/20 focus-visible:outline-none focus-visible:border-primary/40 focus-visible:ring-4 focus-visible:ring-primary/10 md:text-sm"
              >
                {Array.from(new Set([...INTERIOR_ITEM_OPTIONS, l.name].filter(Boolean))).map(
                  (name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            ) : (
              <>
            <div className={`grid gap-2 ${l.siteVisit ? "sm:grid-cols-[1.4fr_0.5fr_0.7fr_0.5fr_1.2fr_auto]" : isConsultation ? "sm:grid-cols-[1.6fr_0.7fr_0.9fr_1.2fr_auto]" : "sm:grid-cols-[1.6fr_0.6fr_0.6fr_0.8fr_auto]"}`}>
              <Input
                placeholder="Item name"
                aria-label="Item name"
                value={l.name}
                onChange={(e) => patch(l.key, "name", e.target.value)}
              />
              {l.siteVisit ? (
                <>
                  <Input
                    type="number"
                    min={0}
                    placeholder="Km"
                    aria-label="Distance in km"
                    value={l.km ?? ""}
                    onChange={(e) =>
                      patchSiteVisit(l.key, "km", e.target.value)
                    }
                  />
                  <Input
                    type="number"
                    min={0}
                    placeholder="Visit charge ₹"
                    aria-label="Visit charge"
                    value={l.visitCharge ?? ""}
                    onChange={(e) =>
                      patchSiteVisit(l.key, "visitCharge", e.target.value)
                    }
                  />
                  <Input
                    type="number"
                    min={0}
                    placeholder="Visits"
                    aria-label="Number of visits"
                    value={l.visits ?? ""}
                    onChange={(e) =>
                      patchSiteVisit(l.key, "visits", e.target.value)
                    }
                  />
                  <div className="text-muted-foreground flex items-center text-xs">
                    Rate auto: {inr(Number(l.rate) || 0)} / visit ×{" "}
                    {Number(l.visits) || 0} visits
                  </div>
                </>
              ) : isConsultation ? (
                <>
                  <Input
                    type="number"
                    min={1}
                    placeholder="No. of calls"
                    aria-label="Number of calls"
                    value={l.quantity}
                    onChange={(e) =>
                      patch(l.key, "quantity", e.target.value)
                    }
                  />
                  <Input
                    type="number"
                    min={0}
                    placeholder="Rate per call ₹"
                    aria-label="Rate per call"
                    value={l.rate}
                    onChange={(e) => patch(l.key, "rate", e.target.value)}
                  />
                  <div className="text-muted-foreground flex items-center text-xs">
                    {Number(l.quantity) || 0} call
                    {(Number(l.quantity) || 0) === 1 ? "" : "s"} ×{" "}
                    {inr(Number(l.rate) || 0)} / call
                  </div>
                </>
              ) : (
                <>
                  <Input
                    type="number"
                    min={0}
                    aria-label="Quantity"
                    value={l.quantity}
                    onChange={(e) =>
                      patch(l.key, "quantity", e.target.value)
                    }
                  />
                  <Input
                    aria-label="Unit"
                    value={l.unit}
                    onChange={(e) => patch(l.key, "unit", e.target.value)}
                  />
                  <Input
                    type="number"
                    min={0}
                    placeholder="Rate"
                    aria-label="Rate"
                    value={l.rate}
                    onChange={(e) => patch(l.key, "rate", e.target.value)}
                  />
                </>
              )}
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Move up"
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Move down"
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="size-4" />
                </Button>
              </div>
            </div>
            <Input
              placeholder="Description (optional)"
              aria-label="Item description"
              value={l.description}
              onChange={(e) => patch(l.key, "description", e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              Total {inr(lineAmount(l))}
            </p>
              </>
            )}
          </li>
        ))}
      </ol>
      )}
    </section>
  );
}
