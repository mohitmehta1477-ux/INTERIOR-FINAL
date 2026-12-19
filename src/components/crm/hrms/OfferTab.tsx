import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Eye, EyeOff, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/crm/db";
import {
  OFFER_STATUSES,
  inr,
  type OfferStatus,
} from "@/lib/crm/hrms";
import { field, card } from "./shared";
import { buildOfferLetter } from "@/lib/crm/offer-template";
import { OfferLetterDocument } from "./OfferLetterhead";
import { OfferLetterActions } from './OfferLetterActions';
import { oneOf } from "@/lib/checked";
import { OFFER_STATUS_VALUES } from "@/lib/crm/row-shapes";

const today = () => new Date().toISOString().slice(0, 10);

export function OfferTab({ manage }: { manage: boolean }) {
  const qc = useQueryClient();
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const offers = useQuery({ queryKey: ["offers"], queryFn: () => db.listOffers() });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [designation, setDesignation] = useState("");
  const [dept, setDept] = useState("");
  const [ctc, setCtc] = useState("0");
  const [joining, setJoining] = useState("");
  const [body, setBody] = useState("");
  const [location, setLocation] = useState("Gurugram, India");
  const [letterDate, setLetterDate] = useState(today());
  const [acceptBy, setAcceptBy] = useState("");
  const [probation, setProbation] = useState("3");
  const [probNotice, setProbNotice] = useState("10");
  const [notice, setNotice] = useState("1 month");
  const [showPreview, setShowPreview] = useState(true);
  const letter = () =>
      buildOfferLetter({
        candidateName: name,
        designation,
        location,
        letterDate,
        joiningDate: joining,
        acceptBy,
        annualCtc: Number(ctc) || 0,
        probationMonths: Number(probation) || 0,
        probationNoticeDays: Number(probNotice) || 0,
        noticeAfterConfirmation: notice,
      });
  const fillTemplate = () => setBody(letter());

  const create = useMutation({
    mutationFn: () =>
      db.createOffer({
        candidate_name: name,
        candidate_email: email || null,
        candidate_phone: null,
        designation_title: designation || null,
        department_id: dept || null,
        annual_ctc: Number(ctc),
        joining_date: joining || null,
        status: "draft",
        body: body || letter(),
      }),
    onSuccess: () => {
      toast.success("Offer letter created");
      setName("");
      setEmail("");
      setBody("");
      void qc.invalidateQueries({ queryKey: ["offers"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OfferStatus }) =>
      db.updateOffer(id, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["offers"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => db.deleteOffer(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["offers"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      {manage ? (
        <section className={card}>
          <h2 className="text-section">New offer letter</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label className="text-xs">Candidate name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Email</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Designation</Label>
              <Input
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Team</Label>
              <select className={field} value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">Select…</option>
                {(departments.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Annual CTC</Label>
              <Input type="number" value={ctc} onChange={(e) => setCtc(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Joining date</Label>
              <Input
                type="date"
                value={joining}
                onChange={(e) => setJoining(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Place of posting</Label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Letter date</Label>
              <Input type="date" value={letterDate} onChange={(e) => setLetterDate(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Accept by</Label>
              <Input type="date" value={acceptBy} onChange={(e) => setAcceptBy(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Probation (months)</Label>
              <Input type="number" value={probation} onChange={(e) => setProbation(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Notice during probation (days)</Label>
              <Input type="number" value={probNotice} onChange={(e) => setProbNotice(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Notice after confirmation</Label>
              <Input value={notice} onChange={(e) => setNotice(e.target.value)} />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Letter body</Label>
              <Button type="button" size="sm" variant="outline" onClick={fillTemplate}>
                Fill standard letter
              </Button>
            </div>
            <Textarea rows={14} className="mt-1 font-mono text-xs" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Letterhead preview</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={showPreview}
                aria-controls="offer-letterhead-preview"
                onClick={() => setShowPreview((visible) => !visible)}
              >
                {showPreview ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                {showPreview ? "Hide preview" : "Show preview"}
              </Button>
            </div>
            <div id="offer-letterhead-preview" hidden={!showPreview} className="mt-2 border border-border bg-muted/40 p-2 sm:p-5">
              <OfferLetterDocument body={body || letter()} preview />
            </div>
          </div>
          <Button
            className="mt-4"
            disabled={!name || create.isPending}
            onClick={() => create.mutate()}
          >
            Create offer
          </Button>
        </section>
      ) : null}

      <section className={card}>
        <h2 className="text-section">Offer letters</h2>
        <div className="mt-4 space-y-2">
          {(offers.data ?? []).map((o) => (
            <div key={o.id} className="hairline bg-secondary/25 hover:bg-secondary/55 transition-colors rounded-lg border px-3.5 py-2.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{o.candidate_name}</span>
                <span className="text-muted-foreground text-xs">
                  {o.designation_title || "—"} · {inr(o.annual_ctc)} ·{" "}
                  {o.joining_date || "no date"}
                </span>
                <Link
                  to="/offer-letter/$offerId"
                  params={{ offerId: o.id }}
                  className="hairline bg-card hover:bg-secondary inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors"
                >
                  <Printer className="size-3.5" /> Print
                </Link>
                <OfferLetterActions offer={o} manage={manage} />
                {manage ? (
                  <>
                    <select
                      className="hairline bg-card h-8 rounded-md border px-2 text-xs"
                      value={o.status}
                      onChange={(e) =>
                        setStatus.mutate({
                          id: o.id,
                          status: oneOf(OFFER_STATUS_VALUES, e.target.value, o.status),
                        })
                      }
                    >
                      {OFFER_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <Button variant="ghost" size="sm" onClick={() => remove.mutate(o.id)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                ) : (
                  <span className="capitalize">{o.status}</span>
                )}
              </div>
              <p className="mt-1 break-all text-xs text-muted-foreground">{o.candidate_email || 'No email saved'}</p>
              {o.body ? (
                <details className="mt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground">View letter content</summary>
                <p className="text-muted-foreground mt-1 whitespace-pre-wrap text-xs">
                  {o.body}
                </p>
                </details>
              ) : null}
            </div>
          ))}
          {offers.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No offer letters yet.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
