import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/integrations/supabase/types";

vi.mock("./quotations.server", () => ({
  makePassword: vi.fn(),
  sendCustomerCredentialsEmail: vi.fn(),
}));
vi.mock("./project-updates.server", () => ({ recordProjectUpdate: vi.fn() }));
vi.mock("./handover-flow.server", () => ({
  constructionHead: vi.fn(async () => ({ deptId: "construction", headId: "head" })),
}));

import { finalizePaidQuotation } from "./finance.server";

type DbCall = { method: string; target: string; body: unknown };
type DbReply = { status?: number; body: unknown };

/**
 * A real database client whose network layer is answered by the test, so the code under test
 * runs against the same client type it uses in production.
 */
function fakeDb(reply: (call: DbCall) => DbReply) {
  const calls: DbCall[] = [];
  const client = createClient<Database>("https://db.example.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const target = new URL(request.url).pathname.replace("/rest/v1/", "");
        const text = await request.text();
        const call: DbCall = { method: request.method, target, body: text ? JSON.parse(text) : null };
        calls.push(call);
        const { status = 200, body } = reply(call);
        return new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
    },
  });
  return { client, calls };
}

const executionQuote = (status: string) => ({
  id: "quote", project_id: "design", purpose: "Execution", status,
  lead_id: "lead", quote_number: "QT-MOHI", items: [], total_amount: 100,
  advance_amount: 30, payment_schedule: [],
});

describe("execution payment finalization", () => {
  it("returns the child project so finance links the payment to execution, not design", async () => {
    const { client, calls } = fakeDb((call) =>
      call.target === "rpc/finalize_execution_payment"
        ? { body: { alreadyPaid: false, projectId: "execution" } }
        : { body: call.target === "quotations" ? [executionQuote("approved")] : [] },
    );
    const result = await finalizePaidQuotation(client, {
      quotationId: "quote", reference: "CONFIRMED", origin: "https://example.test",
    });
    expect(result).toEqual({ alreadyPaid: false, projectId: "execution" });
    expect(calls).toContainEqual({
      method: "POST",
      target: "rpc/finalize_execution_payment",
      body: { _quotation: "quote", _reference: "CONFIRMED" },
    });
    expect(calls.map((call) => call.target)).not.toContain("projects");
  });

  it("does not mark an execution quotation paid when its child project cannot be created", async () => {
    const { client, calls } = fakeDb((call) =>
      call.target === "rpc/finalize_execution_payment"
        ? { status: 400, body: { message: "Project creation failed" } }
        : { body: call.target === "quotations" ? [executionQuote("approved")] : [] },
    );
    await expect(finalizePaidQuotation(client, {
      quotationId: "quote", reference: "CONFIRMED", origin: "https://example.test",
    })).rejects.toThrow("Project creation failed");
    expect(calls.filter((call) => call.method === "PATCH").map((call) => call.target)).not.toContain("quotations");
  });

  it("uses the atomic operation for retries of paid execution quotations", async () => {
    const { client } = fakeDb((call) =>
      call.target === "rpc/finalize_execution_payment"
        ? { body: { alreadyPaid: true, projectId: "execution" } }
        : { body: [executionQuote("paid")] },
    );
    expect(await finalizePaidQuotation(client, { quotationId: "quote", reference: "RETRY", origin: "https://example.test" })).toEqual({ alreadyPaid: true, projectId: "execution" });
  });

  it("propagates stage errors rather than returning a successful payment", async () => {
    const { client } = fakeDb((call) =>
      call.target === "rpc/finalize_execution_payment"
        ? { status: 400, body: { message: "Quotation payment stages are missing" } }
        : { body: [executionQuote("approved")] },
    );
    await expect(finalizePaidQuotation(client, { quotationId: "quote", reference: "CONFIRM", origin: "https://example.test" })).rejects.toThrow("Quotation payment stages are missing");
  });
});
