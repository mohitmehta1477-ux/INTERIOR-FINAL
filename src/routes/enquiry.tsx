import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, CheckCircle2, Clock, ClipboardList, Home, IndianRupee, Megaphone, Loader2, Lock, Mail, MapPin, MessageSquare, Phone, Ruler, ShieldCheck, User } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from '@/components/ui/button';
import { isHostingerBackend } from '@/lib/crm/backend';
import {
  BHK_OPTIONS,
  BUDGET_RANGES,
  HEARD_FROM_OPTIONS,
  PROPERTY_TYPES,
  REQUIREMENTS,
} from "@/lib/enquiry-options";
import { submitEnquiry } from "@/lib/enquiry.functions";
import { LOGO_URL } from "@/lib/brand";
import heroImage from "@/assets/enquiry-hero.jpg";
import { listOf, recordOf, textOr } from "@/lib/checked";
import { MAX_MB, UploadTile, SectionHead, Section, Field, IconInput, Select } from "@/components/enquiry/form-parts";
export const Route = createFileRoute("/enquiry")({
  // An ad's link carries its campaign code, so the enquiry is marked with that campaign in Lead Desk.
  validateSearch: (search: Record<string, unknown>): { ad?: string } => {
    const ad = search["ad"];
    return typeof ad === "string" && /^[a-f0-9]{12}$/.test(ad) ? { ad } : {};
  },
  head: () => ({
    meta: [
      { title: "Interior design enquiry — Interdesigner" },
      {
        name: "description",
        content:
          "Tell us about your project — property details, requirements and budget — and our interior design team will get in touch within 24 hours.",
      },
      { property: "og:title", content: "Let's design your dream space — Interdesigner" },
      {
        property: "og:description",
        content: "Share your project details and our design team will get in touch.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: EnquiryPage,
});

const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/jpg", "application/pdf"];

type FilePayload = { name: string; type: string; data: string };

async function toPayload(file: File): Promise<FilePayload> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of buf) binary += String.fromCharCode(byte);
  return { name: file.name, type: file.type, data: btoa(binary) };
}



function validateFile(f: File | null) {
  if (!f) return true;
  if (!ALLOWED_TYPES.includes(f.type)) {
    toast.error("Only PDF, JPG, JPEG or PNG files are allowed.");
    return false;
  }
  if (f.size > MAX_MB * 1024 * 1024) {
    toast.error(`File must be under ${MAX_MB} MB.`);
    return false;
  }
  return true;
}

function EnquiryPage() {
  const send = useServerFn(submitEnquiry);
  const { ad } = Route.useSearch();
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<{ leadCode: string; name: string; emailSent: boolean } | null>(null);
  const [pinLoading, setPinLoading] = useState(false);
  const [services, setServices] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<File | null>(null);

  const [values, setValues] = useState({
    name: "",
    phone: "",
    email: "",
    property_type: "",
    pincode: "",
    address: "",
    city: "",
    state: "",
    carpet_area: "",
    bhk: "",
    budget_range: "",
    message: "",
    heard_from: "",
    company_website: "", // honeypot — real people leave this empty
  });


  const set = (k: keyof typeof values, v: string) =>
    setValues((prev) => ({ ...prev, [k]: v }));

  async function lookupPincode(pin: string) {
    if (!/^[0-9]{6}$/.test(pin)) return;
    setPinLoading(true);
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
      const json: unknown = await res.json();
      const first = recordOf(listOf(json)[0]);
      const office = recordOf(listOf(first["PostOffice"])[0]);
      const district = office["District"];
      const state = office["State"];
      if (first["Status"] === "Success" && typeof district === "string" && typeof state === "string") {
        setValues((prev) => ({ ...prev, city: district, state }));
      }
    } catch {
      /* user can type city/state manually */
    } finally {
      setPinLoading(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (values.company_website) return; // bot

    const problems: string[] = [];
    if (values.name.trim().length < 2) problems.push("full name");
    if (!/^[0-9+\-\s()]{7,20}$/.test(values.phone.trim())) problems.push("phone number");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) problems.push("email");
    if (!values.property_type) problems.push("property type");
    if (!/^[0-9]{6}$/.test(values.pincode.trim())) problems.push("property location pincode");
    if (!values.carpet_area.trim()) problems.push("carpet area");
    if (!values.bhk) problems.push("property size");
    if (services.length === 0) problems.push("what you need from us");
    if (!values.budget_range) problems.push("estimated budget");
    if (!values.heard_from) problems.push("source");
    if (problems.length) {
      toast.error(`Please complete: ${problems.join(", ")}.`);
      return;
    }
    if (!validateFile(file) || !validateFile(picture)) return;

    const message = [
      services.length > 1 ? `Services needed: ${services.join(", ")}` : "",
      values.message,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 1000);

    setLoading(true);
    try {
      const data = {
          name: values.name,
          phone: values.phone,
          email: values.email,
          property_type: values.property_type,
          bhk: values.bhk,
          carpet_area: values.carpet_area,
          requirement: services[0] ?? "Interior Designing Only",
          budget_range: values.budget_range,
          pincode: values.pincode,
          address: values.address,
          city: values.city,
          state: values.state,
          heard_from: values.heard_from,
          message,
          company_website: "",
          layout: file ? await toPayload(file) : null,
          picture: picture ? await toPayload(picture) : null,
        };
      const result = isHostingerBackend ? await (async () => {
        const response = await fetch('/api/public/hostinger-enquiry', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ad ? { ...data, ad } : data) });
        const body = recordOf(await response.json());
        if (!response.ok) throw new Error(textOr(body['error'], 'Could not submit enquiry.'));
        return { leadCode: textOr(body['leadCode'], ''), emailSent: body['emailSent'] === true };
      })() : await send({ data });

      setDone({ leadCode: result.leadCode, name: values.name, emailSent: result.emailSent });
      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit enquiry.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-16">
        <div className="panel shadow-float animate-in fade-in zoom-in-95 w-full max-w-md p-10 text-center duration-500">
          <div className="bg-accent/12 text-accent ring-accent/15 mx-auto flex size-16 items-center justify-center rounded-full ring-1">
            <CheckCircle2 className="size-8" />
          </div>
          <h1 className="font-editorial mt-7 text-4xl leading-tight font-semibold">
            Thank you, {done.name}
          </h1>
          <p className="text-muted-foreground mt-3.5 text-sm leading-relaxed">
            Your enquiry is with our design team. {done.emailSent ? 'A confirmation has been sent to your email.' : 'Our team will contact you about your requirements.'}
          </p>
          <div className="bg-secondary/55 hairline mt-7 rounded-xl border px-4 py-4">
            <p className="eyebrow">Your enquiry ID</p>
            <p className="numeral mt-1.5 text-xl">{done.leadCode}</p>
          </div>
          <Link
            to="/"
            className="text-muted-foreground hover:text-foreground mt-6 inline-block text-sm underline underline-offset-4"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-5xl px-4 pt-3 pb-14 sm:px-8 sm:pt-10 sm:pb-20">
        {/* Brand */}
        <header className="flex items-center justify-center sm:justify-start">
          <div className="bg-card hairline shadow-soft inline-flex items-center gap-4 rounded-2xl border px-5 py-3 sm:px-6 sm:py-4">
            <img
              src={LOGO_URL}
              alt="Interior Home Expert — Quality Matters"
              className="h-14 w-auto max-w-[240px] object-contain sm:h-20 sm:max-w-[320px]"
            />
            <span className="border-border hidden h-10 border-l sm:block" />
            <span className="text-muted-foreground hidden text-[0.7rem] leading-relaxed tracking-[0.18em] uppercase sm:block">
              Quality
              <br />
              Matters
            </span>
          </div>
        </header>

        {/* Hero */}
        <section className="hairline shadow-raised bg-card mt-3 overflow-hidden rounded-2xl sm:mt-10">
          <div className="grid items-stretch lg:grid-cols-[1.05fr_1fr]">
            <div className="bg-secondary/45 flex flex-col justify-center px-5 py-5 sm:px-10 sm:py-14">
              <h1 className="font-editorial text-[2rem] leading-[1.05] font-normal sm:mt-7 sm:text-[3.4rem]">
                <span className="block sm:inline">Let&rsquo;s Design Something</span>
                <span className="text-accent block italic">Extraordinary</span>
              </h1>
              <ul className="mt-6 grid grid-cols-3 gap-2 sm:mt-9 sm:gap-5">
                {[
                  { icon: ShieldCheck, a: "No login", b: "needed" },
                  { icon: Clock, a: "Response", b: "within 24 hours" },
                  { icon: Lock, a: "Your details", b: "stay private" },
                ].map(({ icon: Icon, a, b }) => (

                  <li key={a} className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <span className="border-accent/50 text-accent flex size-9 shrink-0 items-center justify-center rounded-xl border sm:size-11">
                      <Icon className="size-4 sm:size-5" />
                    </span>
                    <span className="min-w-0 text-[0.6rem] leading-[1.35] sm:text-[0.8rem]">
                      <span className="block font-medium">{a}</span>
                      <span className="text-muted-foreground block">{b}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="relative min-h-[180px] sm:min-h-[240px] lg:min-h-full">
              <img
                src={heroImage}
                alt="Luxury living room interior with gold and marble detailing"
                width={1280}
                height={1280}
                className="absolute inset-0 size-full object-cover"
              />
            </div>
          </div>
        </section>


        {/* Form card */}
        <form
          onSubmit={onSubmit}
          className="bg-card hairline shadow-raised mt-6 rounded-xl border p-5 sm:mt-10 sm:p-10"
        >
          {/* Honeypot */}
          <div className="absolute left-[-9999px] h-0 w-0 overflow-hidden" aria-hidden>
            <label htmlFor="company_website">Company website</label>
            <input
              id="company_website"
              name="company_website"
              tabIndex={-1}
              autoComplete="off"
              value={values.company_website}
              onChange={(e) => set("company_website", e.target.value)}
            />
          </div>

          {/* Your details */}
          <Section title="Your Details" icon={<User className="size-4" />}>
            <div className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">

              <Field id="name" label="Full Name" required>
                <IconInput icon={<User className="size-4" />}>
                  <Input
                    id="name"
                    maxLength={100}
                    placeholder="Enter your full name"
                    className="pl-10"
                    value={values.name}
                    onChange={(e) => set("name", e.target.value)}
                  />
                </IconInput>
              </Field>
              <Field id="phone" label="Phone Number" required>
                <IconInput icon={<Phone className="size-4" />}>
                  <Input
                    id="phone"
                    inputMode="tel"
                    maxLength={20}
                    placeholder="Enter your phone number"
                    className="pl-10"
                    value={values.phone}
                    onChange={(e) => set("phone", e.target.value)}
                  />
                </IconInput>
              </Field>
              <Field id="email" label="Email Address" required>
                <IconInput icon={<Mail className="size-4" />}>
                  <Input
                    id="email"
                    type="email"
                    maxLength={255}
                    placeholder="Enter your email"
                    className="pl-10"
                    value={values.email}
                    onChange={(e) => set("email", e.target.value)}
                  />
                </IconInput>
              </Field>
            </div>
          </Section>

          {/* Property details */}
          <Section title="Property Details" icon={<Home className="size-4" />}>
            <div className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
              <Field id="property_type" label="Property Type" required>
                <Select
                  id="property_type"
                  placeholder="Select property type"
                  options={[...PROPERTY_TYPES]}
                  value={values.property_type}
                  onChange={(v) => set("property_type", v)}
                />
              </Field>
              <Field id="pincode" label="Property Location" required>
                <IconInput icon={<MapPin className="size-4" />}>
                  <Input
                    id="pincode"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 6-digit pincode"
                    className="pl-10"
                    value={values.pincode}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                      set("pincode", v);
                      if (v.length === 6) void lookupPincode(v);
                    }}
                  />
                </IconInput>
                <p className="text-muted-foreground mt-1.5 text-xs">
                  {pinLoading ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="size-3 animate-spin" /> Looking up city &amp;
                      state…
                    </span>
                  ) : (
                    [values.city, values.state].filter(Boolean).join(", ") ||
                    "City & state fill in automatically"
                  )}
                </p>
              </Field>
              <Field id="carpet_area" label="Area (sq. ft.)" required>
                <IconInput icon={<Ruler className="size-4" />}>
                  <Input
                    id="carpet_area"
                    inputMode="numeric"
                    placeholder="Enter area in sq. ft."
                    className="pl-10"
                    value={values.carpet_area}
                    onChange={(e) =>
                      set("carpet_area", e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                  />
                </IconInput>
              </Field>
              <Field id="bhk" label="Property Size" required>
                <Select
                  id="bhk"
                  placeholder="Select property size"
                  options={[...BHK_OPTIONS]}
                  value={values.bhk}
                  onChange={(v) => set("bhk", v)}
                />
              </Field>
            </div>
            <div className="mt-3 sm:mt-5">
              <Field id="address" label="Address / Landmark">
                <Input
                  id="address"
                  maxLength={300}
                  placeholder="Apartment, street, landmark"
                  value={values.address}
                  onChange={(e) => set("address", e.target.value)}
                />
              </Field>
            </div>
          </Section>

          {/* What do you need */}
          <Section
            title="What Do You Need?"
            icon={<ClipboardList className="size-4" />}
            required
          >
            <Select
              id="requirement"
              placeholder="Select a service"
              options={[...REQUIREMENTS]}
              value={services[0] ?? ""}
              onChange={(v) => setServices(v ? [v] : [])}
            />
          </Section>

          {/* 4 & 5 */}
          <div className="hairline grid gap-5 border-t pt-5 sm:grid-cols-2 sm:gap-8 sm:pt-8">
            <div>
              <SectionHead
                title="Overall Budget"
                icon={<IndianRupee className="size-4" />}
                required
              />
              <div className="mt-4 space-y-3 sm:mt-6 sm:space-y-5">
                <Select
                  id="budget_range"
                  placeholder="Select your overall budget range"
                  options={BUDGET_RANGES.map((b) => b.label)}
                  value={values.budget_range}
                  onChange={(v) => set("budget_range", v)}
                />
              </div>
            </div>

            <div className="hairline border-t pt-5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-10">
              <SectionHead
                title="How Did You Hear About Us?"
                icon={<Megaphone className="size-4" />}
                required
              />
              <div className="mt-4 space-y-3 sm:mt-6 sm:space-y-5">
                <Select
                  id="heard_from"
                  placeholder="Select an option"
                  options={[...HEARD_FROM_OPTIONS]}
                  value={values.heard_from}
                  onChange={(v) => set("heard_from", v)}
                />
              </div>
            </div>
          </div>

          {/* Additional requirements */}
          <div className="hairline mt-5 border-t pt-5 sm:mt-8 sm:pt-8">
            <SectionHead
              title="Additional Requirements"
              icon={<MessageSquare className="size-4" />}
            />
            <div className="mt-3 space-y-3 sm:mt-5 sm:space-y-5">
              <Textarea
                id="message"
                maxLength={1000}
                rows={4}
                placeholder="Tell us about your requirements"
                value={values.message}
                onChange={(e) => set("message", e.target.value)}
              />
              <div className="grid gap-3 sm:grid-cols-2 sm:gap-5">
                <UploadTile
                  id="upload"
                  label="Floor Plan / Layout"
                  file={file}
                  onPick={(f) => setFile(f)}
                  validate={validateFile}
                />
                <UploadTile
                  id="upload-picture"
                  label="Site Picture"
                  file={picture}
                  onPick={(f) => setPicture(f)}
                  validate={validateFile}
                />
              </div>
            </div>
          </div>

        </form>

        {/* CTA */}
        <div className="mt-6 flex flex-col items-center sm:mt-8">
          <Button
            type="button"
            disabled={loading}
            onClick={(e) => onSubmit(e)}
            className="bg-foreground text-background inline-flex w-full max-w-sm items-center justify-center gap-3 rounded-lg px-8 py-4 text-[0.8125rem] font-semibold tracking-[0.16em] uppercase transition-opacity duration-200 hover:opacity-90 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                <span className="text-accent">Submit Enquiry</span>
                <ArrowRight className="text-accent size-4" />
              </>
            )}
          </Button>

          <p className="text-muted-foreground mt-4 inline-flex items-center gap-1.5 text-xs">
            <Lock className="size-3" /> We respect your privacy. Your information is safe
            with us.
          </p>
        </div>
      </div>
    </main>
  );
}

