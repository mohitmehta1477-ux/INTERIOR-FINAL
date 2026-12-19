import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toText } from "@/lib/checked";
import { fileSizeText, socialUploadApi } from "@/lib/crm/social-upload";
import { field } from "./shared";

const FIELDS = [["videoMb", "Videos (MP4, MOV)"], ["imageMb", "Images (JPG, PNG, WEBP)"], ["documentMb", "PDF files"]] as const;

/** Super Admin: the largest file of each kind the team may upload, within what the hosting allows. */
export function UploadLimitsSettings() {
  const qc = useQueryClient();
  const limits = useQuery({ queryKey: ["social-upload-limits"], queryFn: socialUploadApi.limits });
  const save = useMutation({
    mutationFn: socialUploadApi.saveLimits,
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["social-upload-limits"] }); toast.success("Upload limits saved"); },
    onError: (error) => toast.error(error.message),
  });
  if (limits.isError) return <p role="alert" className="text-sm text-destructive">{limits.error.message}</p>;
  if (!limits.data) return null;
  const data = limits.data;
  return (
    <section className="grid gap-4 rounded-xl border p-5" aria-label="Upload size limits">
      <div>
        <h2 className="font-semibold">Upload size limits</h2>
        <p className="text-sm text-muted-foreground">
          The largest file of each kind the team can add, in MB (1024 MB = 1 GB). Files are kept in private storage on your Hostinger server, so keep these within its disk space.
          {" "}The most this server allows for any file is {data.ceilingMb} MB.
          {typeof data.freeBytes === "number" ? ` Free space on the server now: ${fileSizeText(data.freeBytes)}.` : ""}
        </p>
      </div>
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); const form = new FormData(e.currentTarget); const value = (name: string) => Number(toText(form.get(name) ?? "")); save.mutate({ videoMb: value("videoMb"), imageMb: value("imageMb"), documentMb: value("documentMb") }); }}>
        {FIELDS.map(([name, title]) => (
          <label key={name} className={field}>{title}<Input key={data[name]} name={name} type="number" min={1} max={data.ceilingMb} step={1} required defaultValue={data[name]} /></label>
        ))}
        <div className="sm:col-span-3"><Button disabled={save.isPending}>{save.isPending ? "Saving…" : "Save upload limits"}</Button></div>
      </form>
    </section>
  );
}
