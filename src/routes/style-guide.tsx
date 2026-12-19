import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/style-guide")({
  head: () => ({
    meta: [
      { title: "Typography Style Guide | Interior Home Expert" },
      {
        name: "description",
        content:
          "Internal reference for the Manrope + Inter type system: heading, body, label and button hierarchy with the underlying design tokens.",
      },
      { property: "og:title", content: "Typography Style Guide" },
      {
        property: "og:description",
        content:
          "Internal reference for the heading, body, label and button hierarchy and the design tokens behind them.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: StyleGuide,
});

const scale = [
  {
    utility: "text-display",
    token: "--text-display",
    value: "clamp(1.875rem → 2.75rem)",
    weight: "600",
    tracking: "-0.022em",
    leading: "1.12",
    use: "Page hero / sign-in headline",
  },
  {
    utility: "text-title",
    token: "--text-h1",
    value: "clamp(1.5rem → 2rem)",
    weight: "600",
    tracking: "-0.019em",
    leading: "1.18",
    use: "Page title (one per screen)",
  },
  {
    utility: "text-section",
    token: "--text-h2",
    value: "clamp(1.1875rem → 1.375rem)",
    weight: "600",
    tracking: "-0.015em",
    leading: "1.3",
    use: "Section heading inside a page",
  },
  {
    utility: "text-card-title",
    token: "0.9375rem",
    value: "15px",
    weight: "600",
    tracking: "-0.009em",
    leading: "1.4",
    use: "Card / panel headers",
  },
  {
    utility: "text-lead",
    token: "clamp(1rem → 1.0625rem)",
    value: "16–17px",
    weight: "400",
    tracking: "-0.008em",
    leading: "1.6",
    use: "Subheading under a title",
  },
  {
    utility: "text-body",
    token: "--text-body",
    value: "clamp(0.9375rem → 0.96rem)",
    weight: "400",
    tracking: "-0.002em",
    leading: "1.65",
    use: "Paragraphs, descriptions",
  },
  {
    utility: "text-label",
    token: "--text-small",
    value: "0.8125rem",
    weight: "500",
    tracking: "-0.001em",
    leading: "20px",
    use: "Form labels, buttons, inputs",
  },
  {
    utility: "text-caption",
    token: "--text-small",
    value: "0.8125rem",
    weight: "400",
    tracking: "0",
    leading: "1.45",
    use: "Helper and secondary text",
  },
  {
    utility: "text-overline",
    token: "--text-micro",
    value: "0.75rem uppercase",
    weight: "600",
    tracking: "0.09em",
    leading: "1rem",
    use: "Table heads, sidebar groups, eyebrows",
  },
];

function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 border-t border-border py-6 md:grid-cols-[10rem_1fr] md:gap-8">
      <code className="text-overline pt-1">{title}</code>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function StyleGuide() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-14 md:px-10 md:py-20">
      <p className="text-overline">Internal reference</p>
      <h1 className="text-display mt-3">Typography style guide</h1>
      <p className="text-lead mt-4 max-w-2xl">
        The type system pairs Manrope for display and headings with Inter for body and
        interface text. Weights stop at 600 — hierarchy comes from size, tracking and
        colour, never heaviness.
      </p>

      <section className="mt-14">
        <h2 className="text-section">Foundations</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="panel p-6">
            <p className="text-overline">Display / headings</p>
            <p className="mt-3 font-display text-3xl font-semibold tracking-tight">
              Manrope
            </p>
            <p className="text-caption mt-2">
              Weights 500 / 600 / 700 — used at 600 in the app.
            </p>
          </div>
          <div className="panel p-6">
            <p className="text-overline">Body / interface</p>
            <p className="mt-3 text-3xl font-medium tracking-tight">Inter</p>
            <p className="text-caption mt-2">
              Optical sizing 14–32, weights 400–600.
            </p>
          </div>
        </div>
      </section>

      <section className="mt-14">
        <h2 className="text-section">Hierarchy</h2>
        <div className="mt-2">
          <Row title="text-display">
            <p className="text-display">Renovations, organised</p>
          </Row>
          <Row title="text-title">
            <p className="text-title">Enquiries overview</p>
          </Row>
          <Row title="text-section">
            <p className="text-section">Recent activity</p>
          </Row>
          <Row title="text-card-title">
            <p className="text-card-title">Pipeline value</p>
          </Row>
          <Row title="text-lead">
            <p className="text-lead">
              A short supporting line that sits beneath a page title and sets context.
            </p>
          </Row>
          <Row title="text-body">
            <p className="text-body">
              Body copy is set at a comfortable 1.65 line height with slightly negative
              tracking so long descriptions stay readable across desktop, tablet and
              mobile without any per-breakpoint overrides.
            </p>
          </Row>
          <Row title="text-label">
            <div className="space-y-2">
              <Label htmlFor="sg-field">Client name</Label>
              <Input id="sg-field" placeholder="e.g. Meera Shah" />
            </div>
          </Row>
          <Row title="text-caption">
            <p className="text-caption">
              Helper text, timestamps and other secondary details.
            </p>
          </Row>
          <Row title="text-overline">
            <p className="text-overline">Section label</p>
          </Row>
        </div>
      </section>

      <section className="mt-14">
        <h2 className="text-section">Controls</h2>
        <p className="text-caption mt-2">
          Buttons and badges inherit label typography: 13px, weight 500, no uppercase.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button>Primary action</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button size="sm">Small</Button>
          <Badge>Badge</Badge>
          <Badge variant="secondary">Secondary</Badge>
        </div>
      </section>

      <section className="mt-14">
        <h2 className="text-section">Tokens</h2>
        <p className="text-caption mt-2">
          Defined in <code>src/styles.css</code>. Use the utility, not raw Tailwind size
          and weight classes.
        </p>
        <div className="panel mt-6 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Utility</TableHead>
                <TableHead>Token / size</TableHead>
                <TableHead>Weight</TableHead>
                <TableHead>Tracking</TableHead>
                <TableHead>Leading</TableHead>
                <TableHead>Used for</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scale.map((r) => (
                <TableRow key={r.utility}>
                  <TableCell className="font-medium">{r.utility}</TableCell>
                  <TableCell className="text-muted-foreground">
                    <span className="block">{r.token}</span>
                    <span className="block text-xs">{r.value}</span>
                  </TableCell>
                  <TableCell>{r.weight}</TableCell>
                  <TableCell>{r.tracking}</TableCell>
                  <TableCell>{r.leading}</TableCell>
                  <TableCell className="text-muted-foreground">{r.use}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="mt-14">
        <h2 className="text-section">Rules</h2>
        <ul className="text-body mt-4 space-y-2 list-disc pl-5">
          <li>One <code>text-title</code> per screen; sections use <code>text-section</code>.</li>
          <li>Never exceed weight 600 — no <code>font-bold</code> or <code>font-black</code>.</li>
          <li>Uppercase only via <code>text-overline</code> / <code>eyebrow</code>.</li>
          <li>Numeric data uses <code>numeral</code> or <code>tabular-nums</code> for aligned columns.</li>
          <li>All sizes are fluid — do not add responsive font-size overrides.</li>
        </ul>
      </section>
    </main>
  );
}
