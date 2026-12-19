import { ChevronDown, UploadCloud } from "lucide-react";

/** Largest upload the enquiry form accepts, in megabytes. */
export const MAX_MB = 10;

export function UploadTile({
  id,
  label,
  file,
  onPick,
  validate,
}: {
  id: string;
  label: string;
  file: File | null;
  onPick: (f: File | null) => void;
  validate: (f: File | null) => boolean;
}) {
  return (
    <div>
      <p className="text-label">
        {label} <span className="text-muted-foreground font-normal">(Optional)</span>
      </p>
      <label
        htmlFor={id}
        className={`mt-2 flex cursor-pointer items-center justify-center gap-3 rounded-lg border border-dashed px-4 py-6 text-center transition-colors duration-200 ${
          file
            ? "border-accent/60 bg-accent/6"
            : "border-border hover:border-accent/50 bg-secondary/25"
        }`}
      >
        <UploadCloud className="text-accent size-6 shrink-0" />
        <span className="min-w-0">
          <span className="block truncate text-[0.8125rem] font-medium">
            {file ? file.name : "Click to upload"}
            {!file && (
              <span className="text-muted-foreground font-normal"> or drag and drop</span>
            )}
          </span>
          <span className="text-muted-foreground block text-xs">
            JPG, PNG, PDF (Max {MAX_MB}MB)
          </span>
        </span>
      </label>
      <input
        id={id}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          if (validate(f)) onPick(f);
          else e.target.value = "";
        }}
      />
      {file && (
        <button
          type="button"
          onClick={() => onPick(null)}
          className="text-muted-foreground hover:text-foreground mt-2 text-xs underline underline-offset-4"
        >
          Remove file
        </button>
      )}
    </div>
  );
}




export function SectionHead({
  title,
  subtitle,
  icon,
  required,
}: {
  title: string;
  subtitle?: string | undefined;
  icon: React.ReactNode;
  required?: boolean | undefined;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="bg-accent/10 text-accent flex size-9 shrink-0 items-center justify-center rounded-full">
        {icon}
      </span>
      <div className="min-w-0">
        <h2 className="text-accent text-[0.8125rem] font-semibold tracking-[0.14em] uppercase">
          {title}
          {required && <span className="text-destructive ml-1">*</span>}
        </h2>
        {subtitle && (
          <p className="text-muted-foreground mt-0.5 text-xs">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

export function Section({
  title,
  subtitle,
  icon,
  required,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  icon: React.ReactNode;
  required?: boolean | undefined;
  children: React.ReactNode;
}) {
  return (
    <section className="hairline border-b pb-5 last:border-b-0 last:pb-0 [&+section]:pt-5 sm:pb-8 sm:[&+section]:pt-8">
      <SectionHead title={title} subtitle={subtitle} icon={icon} required={required} />
      <div className="mt-4 sm:mt-6">{children}</div>
    </section>
  );
}

export function Field({
  id,
  label,
  required,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-label mb-1 block sm:mb-1.5">
        {label} {required && <span className="text-destructive">*</span>}
      </label>
      {children}
    </div>
  );
}

export function IconInput({
  icon,
  children,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <span className="text-accent/70 pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2">
        {icon}
      </span>
      {children}
    </div>
  );
}

export function Select({
  id,
  placeholder,
  options,
  value,
  onChange,
}: {
  id: string;
  placeholder: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`border-input bg-card focus-visible:border-accent focus-visible:ring-accent/25 h-10 w-full appearance-none rounded-lg border px-3.5 pr-10 text-[0.8125rem] outline-none focus-visible:ring-[3px] ${
          value ? "text-foreground" : "text-muted-foreground"
        }`}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o} value={o} className="text-foreground">
            {o}
          </option>
        ))}
      </select>
      <ChevronDown className="text-muted-foreground pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2" />
    </div>
  );
}
