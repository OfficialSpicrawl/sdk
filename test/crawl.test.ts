import { describe, expect, it } from "vitest";
import { APITimeoutError, BadRequestError, ConflictError, InsufficientCreditsError, NotFoundError, Spicrawl } from "../src/index.js";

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
const problem = (status: number, code: string) =>
  json({ type: "about:blank", title: code, status, code, detail: code }, status, { "content-type": "application/problem+json" });
const body = (c: Call) => JSON.parse(c.init.body as string);
const path = (c: Call) => `${c.init.method} ${c.url.replace("https://api.test", "")}`;

const crawl = (status: string) => ({
  id: "c1",
  status,
  url: "https://a.com/",
  created_at: "2026-12-07T09:30:00Z",
  finished_at: null,
  counts: { done: 1 },
  truncated: false,
  credits_used: 1,
  error: null,
});
const pg = (url: string) => ({ url, depth: 1, status: "done", content: "# x" });

describe("map", () => {
  it("POST /v1/map sends the params and returns links with credits", async () => {
    const { client, calls } = mock(() =>
      json({ url: "https://a.com/", links: [{ url: "https://a.com/x", source: "sitemap" }], total: 1, truncated: false, complete: true, credits_charged: 3 }),
    );
    const r = await client.map({ url: "https://a.com", include_paths: ["/x*"], limit: 10 });
    expect(path(calls[0]!)).toBe("POST /v1/map");
    expect(body(calls[0]!)).toEqual({ url: "https://a.com", include_paths: ["/x*"], limit: 10 });
    expect(r.links[0]!.source).toBe("sitemap");
    expect(r.credits_charged).toBe(3);
  });

  it("400 is a BadRequestError and is not retried", async () => {
    const { client, calls } = mock(() => problem(400, "ERR::SECURITY::INVALID_URL"));
    await expect(client.map({ url: "ftp://a" })).rejects.toBeInstanceOf(BadRequestError);
    expect(calls).toHaveLength(1);
  });
});

describe("crawl", () => {
  it("start POSTs the body and returns the 202 answer", async () => {
    const { client, calls } = mock(() => json({ id: "c1", status: "running", url: "https://a.com/", estimate_credits: 20 }, 202));
    const r = await client.crawl.start({ url: "https://a.com", limit: 20, scrape_options: { response_format: "html" } });
    expect(path(calls[0]!)).toBe("POST /v1/crawl");
    expect(body(calls[0]!)).toEqual({ url: "https://a.com", limit: 20, scrape_options: { response_format: "html" } });
    expect(r.id).toBe("c1");
    expect(r._meta.status).toBe(202);
  });

  it("start sends links, ai_extract and json format; pages carry links and data", async () => {
    const { client, calls } = mock(
      () => json({ id: "c1", status: "running", url: "https://a.com/", estimate_credits: 5 }, 202),
      () => json({ data: [{ ...pg("u1"), links: ["https://a.com/x"], data: { title: "T" }, metadata: { content_truncated: true } }], next_cursor: null }),
    );
    const scrape_options = { response_format: "json", links: true, ai_extract: { prompt: "the title" } } as const;
    await client.crawl.start({ url: "https://a.com", limit: 5, scrape_options });
    expect(body(calls[0]!).scrape_options).toEqual(scrape_options);
    await client.crawl.start({ url: "https://a.com", limit: 5, scrape_options: { ai_extract: { schema: { type: "object" } } } }).catch(() => {});
    const page = await client.crawl.pages("c1");
    const p = page.data[0]!;
    expect(p.links).toEqual(["https://a.com/x"]);
    expect(p.data).toEqual({ title: "T" });
    expect(p.metadata?.content_truncated).toBe(true);
  });

  it("webhooks accept the crawl events", async () => {
    const { client, calls } = mock(() => json({ id: "w1" }, 201));
    await client.webhooks.create({ url: "https://h.test/x", name: "n", events: ["crawl.started", "crawl.page", "crawl.completed", "crawl.failed"] });
    expect(body(calls[0]!).events).toHaveLength(4);
  });

  it("start maps 400, 402 and 409 to typed errors", async () => {
    const { client } = mock(() => problem(400, "ERR::REQUEST::INVALID_PARAMETER"), () => problem(402, "ERR::BILLING::INSUFFICIENT_CREDITS"), () => problem(409, "ERR::LIMIT::CONCURRENT_CRAWLS"));
    await expect(client.crawl.start({ url: "https://a.com", limit: 0 })).rejects.toBeInstanceOf(BadRequestError);
    await expect(client.crawl.start({ url: "https://a.com", limit: 5 })).rejects.toBeInstanceOf(InsufficientCreditsError);
    await expect(client.crawl.start({ url: "https://a.com", limit: 5 })).rejects.toBeInstanceOf(ConflictError);
  });

  it("get, cancel and list use the right routes; ids are escaped", async () => {
    const { client, calls } = mock(() => json(crawl("running")), () => json(crawl("cancelled")), () => json({ data: [crawl("completed")] }));
    expect((await client.crawl.get("a/b")).status).toBe("running");
    expect((await client.crawl.cancel("c1")).status).toBe("cancelled");
    expect((await client.crawl.list()).data).toHaveLength(1);
    expect(calls.map(path)).toEqual(["GET /v1/crawl/a%2Fb", "POST /v1/crawl/c1/cancel", "GET /v1/crawl"]);
  });

  it("get answers 404 as NotFoundError", async () => {
    const { client } = mock(() => problem(404, "ERR::REQUEST::NOT_FOUND"));
    await expect(client.crawl.get("nope")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("pages: one page by await, every page by for await, params forwarded", async () => {
    const { client, calls } = mock(
      () => json({ data: [pg("u1"), pg("u2")], next_cursor: "k1" }),
      () => json({ data: [pg("u3")], next_cursor: null }),
    );
    const urls: string[] = [];
    for await (const p of client.crawl.pages("c1", { status: "done", limit: 2 })) urls.push(p.url);
    expect(urls).toEqual(["u1", "u2", "u3"]);
    expect(calls[0]!.url).toContain("/v1/crawl/c1/pages?");
    expect(calls[0]!.url).toContain("status=done");
    expect(calls[0]!.url).toContain("limit=2");
    expect(calls[1]!.url).toContain("cursor=k1");
  });

  it("pages: awaiting gives one page with hasNextPage", async () => {
    const { client, calls } = mock(() => json({ data: [pg("u1")], next_cursor: "k1" }));
    const page = await client.crawl.pages("c1");
    expect(page.data).toHaveLength(1);
    expect(page.hasNextPage()).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("waitForCompletion polls until terminal and reports progress", async () => {
    const { client, calls } = mock(() => json(crawl("running")), () => json(crawl("running")), () => json(crawl("completed")));
    const seen: string[] = [];
    const r = await client.crawl.waitForCompletion("c1", { onProgress: (c) => seen.push(c.status) });
    expect(r.status).toBe("completed");
    expect(seen).toEqual(["running", "running", "completed"]);
    expect(calls).toHaveLength(3);
  });

  it("waitForCompletion times out with APITimeoutError", async () => {
    const { client } = mock(() => json(crawl("running")));
    await expect(client.crawl.waitForCompletion("c1", { timeoutMs: 0 })).rejects.toBeInstanceOf(APITimeoutError);
  });
});
