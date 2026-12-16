import { describe, expect, it } from "vitest";
import { APITimeoutError, ConflictError, InsufficientCreditsError, NotFoundError, Spicrawl } from "../src/index.js";

interface Call {
  url: string;
  init: RequestInit;
}

function mock(...handlers: Array<() => Response>) {
  const calls: Call[] = [];
  let i = 0;
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return handlers[Math.min(i++, handlers.length - 1)]!();
  };
  const client = new Spicrawl({ apiKey: "spicrawl_test_abc", baseURL: "https://api.test", fetch });
  client._transport.sleep = async () => {};
  return { client, calls };
}

const json = (b: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, headers: Record<string, string> = {}) =>
  json({ type: "about:blank", title: code, status, code, detail: code }, status, { "content-type": "application/problem+json", ...headers });
const body = (c: Call) => JSON.parse(c.init.body as string);
const path = (c: Call) => `${c.init.method} ${c.url.replace("https://api.test", "")}`;

const audit = (status: string, extra: object = {}) => ({
  id: "a1",
  status,
  url: "https://a.com/",
  preset: "full",
  region: "global",
  created_at: "2026-12-15T09:30:00Z",
  started_at: null,
  completed_at: null,
  credits: 3,
  error: null,
  report: null,
  ...extra,
});

describe("audit", () => {
  it("start POSTs the body and returns the 202 answer", async () => {
    const { client, calls } = mock(() => json({ id: "a1", status: "queued", status_url: "/v1/audit/a1", estimate_credits: 45 }, 202));
    const r = await client.audit.start({ url: "https://a.com", preset: "compliance", region: "IN", max_pages: 15 });
    expect(path(calls[0]!)).toBe("POST /v1/audit");
    expect(body(calls[0]!)).toEqual({ url: "https://a.com", preset: "compliance", region: "IN", max_pages: 15 });
    expect(r.id).toBe("a1");
    expect(r.estimate_credits).toBe(45);
    expect(r._meta.status).toBe(202);
  });

  it("start is not retried after a 5xx", async () => {
    const { client, calls } = mock(() => problem(503, "ERR::INTERNAL::UNAVAILABLE"), () => json({ id: "a1" }, 202));
    await expect(client.audit.start({ url: "https://a.com" })).rejects.toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it("start maps 402 and 409 to typed errors", async () => {
    const { client } = mock(() => problem(402, "ERR::BILLING::INSUFFICIENT_CREDITS"), () => problem(409, "ERR::LIMIT::CONCURRENT_CRAWLS"));
    await expect(client.audit.start({ url: "https://a.com" })).rejects.toBeInstanceOf(InsufficientCreditsError);
    await expect(client.audit.start({ url: "https://a.com" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("get and cancel use the right routes; ids are escaped; the report is typed", async () => {
    const report = { id: "a1", status: "completed", summary: { high: 1, medium: 0, low: 0, info: 0 }, findings: [], coverage: [{ source: "rdap", status: "unavailable", reason: "x" }] };
    const { client, calls } = mock(() => json(audit("completed", { report })), () => json(audit("cancelled")));
    const got = await client.audit.get("a/b");
    expect(got.report?.coverage[0]?.source).toBe("rdap");
    expect((await client.audit.cancel("a1")).status).toBe("cancelled");
    expect(calls.map(path)).toEqual(["GET /v1/audit/a%2Fb", "POST /v1/audit/a1/cancel"]);
  });

  it("get answers 404 as NotFoundError and cancel of a finished audit as ConflictError", async () => {
    const { client } = mock(() => problem(404, "ERR::REQUEST::NOT_FOUND"), () => problem(409, "ERR::REQUEST::CONFLICT"));
    await expect(client.audit.get("nope")).rejects.toBeInstanceOf(NotFoundError);
    await expect(client.audit.cancel("a1")).rejects.toBeInstanceOf(ConflictError);
  });

  it("list: one page by await, every audit by for await, params forwarded", async () => {
    const { client, calls } = mock(
      () => json({ data: [audit("completed", { id: "a1" }), audit("running", { id: "a2" })], next_cursor: "k1" }),
      () => json({ data: [audit("failed", { id: "a3" })], next_cursor: null }),
    );
    const ids: string[] = [];
    for await (const a of client.audit.list({ limit: 2 })) ids.push(a.id);
    expect(ids).toEqual(["a1", "a2", "a3"]);
    expect(calls[0]!.url).toContain("/v1/audit?");
    expect(calls[0]!.url).toContain("limit=2");
    expect(calls[1]!.url).toContain("cursor=k1");
  });

  it("list: awaiting gives one page with hasNextPage", async () => {
    const { client, calls } = mock(() => json({ data: [audit("running")], next_cursor: "k1" }));
    const page = await client.audit.list();
    expect(page.data).toHaveLength(1);
    expect(page.hasNextPage()).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("waitForCompletion polls until terminal and reports progress", async () => {
    const { client, calls } = mock(() => json(audit("queued")), () => json(audit("running")), () => json(audit("completed")));
    const seen: string[] = [];
    const r = await client.audit.waitForCompletion("a1", { onProgress: (a) => seen.push(a.status) });
    expect(r.status).toBe("completed");
    expect(seen).toEqual(["queued", "running", "completed"]);
    expect(calls).toHaveLength(3);
  });

  it("waitForCompletion returns a failed audit with its error", async () => {
    const { client } = mock(() => json(audit("failed", { error: { code: "AUDIT_TIMEOUT", message: "x" } })));
    const r = await client.audit.waitForCompletion("a1");
    expect(r.error?.code).toBe("AUDIT_TIMEOUT");
  });

  it("waitForCompletion times out", async () => {
    const { client } = mock(() => json(audit("running")));
    await expect(client.audit.waitForCompletion("a1", { timeoutMs: 0 })).rejects.toBeInstanceOf(APITimeoutError);
  });

  it("webhooks accept the audit events", async () => {
    const { client, calls } = mock(() => json({ id: "w1" }, 201));
    await client.webhooks.create({ url: "https://h.test/x", name: "n", events: ["audit.completed", "audit.failed"] });
    expect(body(calls[0]!).events).toEqual(["audit.completed", "audit.failed"]);
  });
});
