import { useServerFn } from "@tanstack/react-start";

import { isHostingerBackend } from "./backend";
import { recordOf } from "@/lib/checked";

/**
 * Hostinger (MySQL) versions of feature server functions, with the same
 * `({ data })` call shape so screens can switch backend without other changes.
 */
async function call<T>(action: string, data?: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch("/api/hostinger/account", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(data === undefined ? { action } : { action, data }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Request failed");
  return body;
}
type Opts<I> = { data?: I } | undefined;
/** A twin with a fixed response type, for calls made directly. */
const typedFn = <I, R>(action: string, headers?: Record<string, string>) => (opts?: Opts<I>) => call<R>(action, opts?.data, headers);
/** A twin whose response type the caller names, usually through the Cloud function it replaces. */
const fn = <I = unknown>(action: string, headers?: Record<string, string>) => <R>(opts?: Opts<I>): Promise<R> => call<R>(action, opts?.data, headers);

export const hostingerOps = {
  sendOfferEmail: typedFn<{ id: string }, { queued: boolean; alreadySent: boolean }>('send-offer-email'),
  listEscalations: fn("escalations"),
  listEscalationEvents: fn("escalation-events"),
  raiseEscalation: fn("raise-escalation", { "x-crm-upload": "escalation" }),
  addEscalationFiles: fn("add-escalation-files", { "x-crm-upload": "escalation" }),
  resolveEscalation: fn("resolve-escalation"),
  confirmEscalation: fn("confirm-escalation"),
  listMyApprovals: fn("my-approvals"),
  getSlaBoard: fn("sla-board"),
  getReconciliation: fn("reconciliation"),
  reassignTeamManager: fn("reassign-manager"),
  getQuotationSettings: fn("company-settings"),
  getPaymentSettings: fn("payment-settings"),
  getMailQueue: fn("mail-queue"),
  getBiometricCaptures: fn("biometric-captures"),
  saveBiometricSecurity: typedFn<{ allowedCidrs: string[] }, { allowedCidrs: string[]; attendanceEnabled: false; deviceAuthentication: "not-verified" }>("save-biometric-security"),
  retryMailJobs: fn("retry-mail-jobs"),
  listVisitRequests: fn("visit-requests"),
  requestSiteVisit: fn("request-site-visit"),
  decideSiteVisit: fn("decide-site-visit"),
  sendVisitReport: fn("send-visit-report", { "x-crm-upload": "site-visit" }),
  /** Private photos are streamed through the signed-in session and shown as local browser links. */
  listVisitReports: async (opts?: Opts<unknown>) => {
    const rows = await call<{ id: string; title: string; notes: string; created_at: string; photoIds: string[] }[]>("visit-reports", opts?.data);
    return Promise.all(rows.map(async ({ photoIds, ...r }) => ({
      ...r,
      photos: await Promise.all(photoIds.map(async (id) => {
        const { file } = await call<{ file: { mime: string; data: string } }>("visit-photo", { id });
        return URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))], { type: file.mime }));
      })),
    })));
  },
  savePaymentSettings: fn("save-payment-settings", { "x-crm-upload": "payment-qr" }),
  saveQuotationSettings: fn("save-company-settings"),
  saveServiceTerms: <R>(opts?: Opts<unknown>) => {
    const data = recordOf(opts?.data);
    return call<R>("save-service-setting", { kind: "terms", service: data["service"], items: data["terms"] });
  },
  saveServiceDeliverables: <R>(opts?: Opts<unknown>) => {
    const data = recordOf(opts?.data);
    return call<R>("save-service-setting", { kind: "deliverables", service: data["service"], items: data["items"] });
  },
};

/** Picks the Cloud server function or its Hostinger twin; hooks stay unconditional. */
export function useCrmFn<A extends unknown[], R>(
  cloud: (...args: A) => Promise<R>,
  hostinger: NoInfer<(...args: A) => Promise<R>>,
): (...args: A) => Promise<R> {
  const cloudFn = useServerFn(cloud);
  return isHostingerBackend ? hostinger : cloudFn;
}

export async function downloadHostingerIssueFile(id: string) {
  const { file } = await call<{ file: { name: string; mime: string; data: string } }>("escalation-file", { id });
  const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
