import { describe, expect, it } from "vitest";
import {
  APIConnectionError,
  APITimeoutError,
  AuthenticationError,
  BadRequestError,
  ERROR_CODES,
  InsufficientCreditsError,
  InternalServerError,
  Page,
  PagePromise,
  RateLimitError,
  Spicrawl,
  SpicrawlError,
  type JobPosting,
  type JobSearchParams,
  type JobSearchResponse,
  type Jobs,
} from "../src/index.js";

type Handler = () => Response;

interface Call {
  url: string;
  init: RequestInit;
}

function mock(...handlers: Handler[]) {
  const calls: Call[] = [];
  let i = 0;
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return handlers[Math.min(i++, handlers.length - 1)]!();
  };
  const sleeps: number[] = [];
  const client = new Spicrawl({ apiKey: "spicrawl_test_abc", baseURL: "https://api.test", fetch });
  client._transport.sleep = async (ms) => {
    sleeps.push(ms);
  };
  return { client, calls, sleeps };
}

const json = (b: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", ...headers } });

const problem = (status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  new Response(
    JSON.stringify({ type: "https://docs.spicrawl.com/errors#x", title: "t", status, code, detail: `detail for ${code}`, request_id: "01REQ", ...extra }),
    { status, headers: { "content-type": "application/problem+json", ...headers } },
  );

const connRefused = (): Response => {
  const err = new TypeError("fetch failed");
  (err as { cause?: unknown }).cause = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  throw err;
};
const connReset = (): Response => {
  const err = new TypeError("fetch failed");
  (err as { cause?: unknown }).cause = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
  throw err;
};

const body = (c: Call) => JSON.parse(c.init.body as string);
const job = (id: string) => ({ id, platform: "greenhouse", title: `Designer ${id}`, company: "Acme", apply_url: `https://a.com/${id}` });
const ids = (xs: JobPosting[]) => xs.map((j) => j.id);

const params: JobSearchParams = { title: "ui ux designer", workplace: ["remote"], limit: 2, include_description: true };
const daily = (retryAfter = "3600") =>
  problem(429, "ERR::LIMIT::DAILY_LIMIT_EXCEEDED", { retryable: false, detail: "Daily job search limit reached." }, {
    "retry-after": retryAfter,
    "x-jobs-daily-limit": "5",
    "x-jobs-daily-remaining": "0",
  });

describe("jobs.search: request", () => {
  it("is a POST to /v1/jobs/search with the params as the JSON body", async () => {
    const { client, calls } = mock(() => json({ jobs: [], credits_used: 2 }));
    await client.jobs.search(params);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.url).toBe("https://api.test/v1/jobs/search");
    expect((calls[0]!.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(body(calls[0]!)).toEqual(params);
    expect(body(calls[0]!)).not.toHaveProperty("cursor");
  });

  it("empty params send {}; no argument sends {} too", async () => {
    const { client, calls } = mock(() => json({ jobs: [], credits_used: 2 }));
    await client.jobs.search({});
    await client.jobs.search();
    expect(calls[0]!.init.body).toBe("{}");
    expect(calls[1]!.init.body).toBe("{}");
  });

  it("is lazy until awaited", async () => {
    const { client, calls } = mock(() => json({ jobs: [], credits_used: 2 }));
    const p = client.jobs.search(params);
    expect(p).toBeInstanceOf(PagePromise);
    expect(calls).toHaveLength(0);
    await p;
    expect(calls).toHaveLength(1);
  });
});

describe("jobs.search: pages", () => {
  it("await gives one page: data, body.credits_used, body.next_cursor, and _meta", async () => {
    const { client, calls } = mock(() =>
      json({ jobs: [job("a"), job("b")], next_cursor: "c1", credits_used: 2 }, 200, {
        "x-credits-charged": "2",
        "x-request-id": "01JOBS",
        "x-jobs-daily-remaining": "4",
      }),
    );
    const page = await client.jobs.search(params);
    expect(page).toBeInstanceOf(Page);
    expect(ids(page.data)).toEqual(["a", "b"]);
    expect(page.body.credits_used).toBe(2);
    expect(page.body.next_cursor).toBe("c1");
    expect(page.hasNextPage()).toBe(true);
    expect(page.nextParams).toEqual({ ...params, cursor: "c1" });
    // meta: same shape as every other PagePromise resource (page._meta from the transport's body._meta)
    expect(page._meta.status).toBe(200);
    expect(page._meta.creditsCharged).toBe(2);
    expect(page._meta.requestId).toBe("01JOBS");
    expect(page._meta.headers.get("x-jobs-daily-remaining")).toBe("4");
    expect((page.body as unknown as { _meta: unknown })._meta).toBe(page._meta);
    // _meta is non-enumerable: the raw body serialises without it
    expect(Object.keys(page.body)).not.toContain("_meta");
    expect(JSON.parse(JSON.stringify(page.body))).toEqual({ jobs: [job("a"), job("b")], next_cursor: "c1", credits_used: 2 });
    expect(calls).toHaveLength(1);
  });

  it("for await walks 3 pages following next_cursor, keeps every other param, then stops", async () => {
    const { client, calls } = mock(
      () => json({ jobs: [job("a"), job("b")], next_cursor: "c1", credits_used: 2 }),
      () => json({ jobs: [job("c"), job("d")], next_cursor: "c2", credits_used: 2 }),
      () => json({ jobs: [job("e")], credits_used: 2 }),
      () => {
        throw new Error("fetched past the last page");
      },
    );
    const got: string[] = [];
    for await (const j of client.jobs.search(params)) got.push(j.id);
    expect(got).toEqual(["a", "b", "c", "d", "e"]);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.init.method === "POST" && c.url === "https://api.test/v1/jobs/search")).toBe(true);
    expect(body(calls[0]!)).toEqual(params);
    expect(body(calls[1]!)).toEqual({ ...params, cursor: "c1" });
    expect(body(calls[2]!)).toEqual({ ...params, cursor: "c2" });
    expect(params).not.toHaveProperty("cursor"); // the caller's object is not mutated
  });

  it("getNextPage on the last page throws without a request", async () => {
    const { client, calls } = mock(() => json({ jobs: [job("a")], credits_used: 2 }));
    const page = await client.jobs.search(params);
    expect(page.hasNextPage()).toBe(false);
    await expect(page.getNextPage()).rejects.toThrow(/No next page/);
    expect(calls).toHaveLength(1);
  });

  it("breaking out stops before the next (billed) page is fetched", async () => {
    const { client, calls } = mock(
      () => json({ jobs: [job("a"), job("b")], next_cursor: "c1", credits_used: 2 }),
      () => json({ jobs: [job("c")], credits_used: 2 }),
    );
    for await (const j of client.jobs.search(params)) if (j.id === "a") break;
    expect(calls).toHaveLength(1);
  });

  it("an empty first page with matches_without_date_filters: no items, one request, hint on body", async () => {
    const { client, calls } = mock(() => json({ jobs: [], credits_used: 2, matches_without_date_filters: true }));
    const q: JobSearchParams = { companies: ["Acme"], posted_within: "24h" };
    const page = await client.jobs.search(q);
    expect(page.data).toEqual([]);
    expect(page.hasNextPage()).toBe(false);
    expect(page.body.matches_without_date_filters).toBe(true);
    const got: JobPosting[] = [];
    for await (const j of client.jobs.search(q)) got.push(j);
    expect(got).toEqual([]);
    expect(calls).toHaveLength(2);
  });
});

describe("jobs.search: errors", () => {
  const cases: [number, string, new (...a: never[]) => Error][] = [
    [400, "ERR::REQUEST::MISSING_PARAMETER", BadRequestError],
    [400, "ERR::REQUEST::INVALID_PARAMETER", BadRequestError],
    [401, "ERR::AUTH::INVALID_KEY", AuthenticationError],
    [402, "ERR::LIMIT::QUOTA_EXCEEDED", InsufficientCreditsError],
  ];
  for (const [status, code, Cls] of cases) {
    it(`${status} ${code} -> ${Cls.name}, not retried`, async () => {
      const { client, calls } = mock(() => problem(status, code, { retryable: false }));
      const err = (await client.jobs.search({}).catch((e) => e)) as SpicrawlError;
      expect(err).toBeInstanceOf(Cls);
      expect(err.status).toBe(status);
      expect(err.code).toBe(code);
      expect(err.detail).toBe(`detail for ${code}`);
      expect(err.requestId).toBe("01REQ");
      expect(calls).toHaveLength(1);
    });
  }

  it("429 DAILY_LIMIT_EXCEEDED -> RateLimitError, not retried or slept", async () => {
    const { client, calls, sleeps } = mock(daily);
    const err = (await client.jobs.search(params).catch((e) => e)) as RateLimitError;
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.code).toBe("ERR::LIMIT::DAILY_LIMIT_EXCEEDED");
    expect(err.retryable).toBe(false);
    expect(err.retryAfterSeconds).toBe(3600);
    expect(err.headers?.get("x-jobs-daily-remaining")).toBe("0");
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("429 DAILY_LIMIT_EXCEEDED without `retryable` is still not retried (Retry-After past 60 s)", async () => {
    const { client, calls, sleeps } = mock(() =>
      problem(429, "ERR::LIMIT::DAILY_LIMIT_EXCEEDED", {}, { "retry-after": "40000" }),
    );
    await expect(client.jobs.search(params)).rejects.toBeInstanceOf(RateLimitError);
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("429 DAILY_LIMIT_EXCEEDED mid-iteration throws after yielding page 1's items", async () => {
    const { client, calls, sleeps } = mock(() => json({ jobs: [job("a"), job("b")], next_cursor: "c1", credits_used: 2 }), daily);
    const got: string[] = [];
    const err = await (async () => {
      for await (const j of client.jobs.search(params)) got.push(j.id);
    })().catch((e) => e);
    expect(got).toEqual(["a", "b"]);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.code).toBe("ERR::LIMIT::DAILY_LIMIT_EXCEEDED");
    expect(calls).toHaveLength(2);
    expect(body(calls[1]!)).toEqual({ ...params, cursor: "c1" });
    expect(sleeps).toEqual([]);
  });

  it("ERROR_CODES lists the daily job search limit", () => {
    expect(ERROR_CODES).toContain("ERR::LIMIT::DAILY_LIMIT_EXCEEDED");
  });
});

describe("jobs.search: retry policy (billed POST, same as brand.get)", () => {
  // Every scenario is run against brand.get, another billed POST without an idempotency key,
  // and jobs.search must make exactly as many requests.
  const scenarios: { name: string; handlers: Handler[]; calls: number; ok: boolean; err?: new (...a: never[]) => Error; sleeps?: number[] }[] = [
    { name: "500 retryable:true is not retried", handlers: [() => problem(500, "ERR::INTERNAL::ERROR", { retryable: true })], calls: 1, ok: false, err: InternalServerError },
    { name: "503 with Retry-After is not retried", handlers: [() => problem(503, "ERR::INTERNAL::UNAVAILABLE", { retryable: true }, { "retry-after": "1" })], calls: 1, ok: false, err: InternalServerError },
    { name: "connection reset (may have been sent) is not retried", handlers: [connReset], calls: 1, ok: false, err: APIConnectionError },
    { name: "ECONNREFUSED (never sent) is retried, then succeeds", handlers: [connRefused, () => json({ jobs: [], credits_used: 2, url: "u", final_url: "u" })], calls: 2, ok: true },
    {
      name: "per-key 429 RATE_LIMITED is retried after Retry-After, then succeeds",
      handlers: [() => problem(429, "ERR::LIMIT::RATE_LIMITED", { retryable: true }, { "retry-after": "7" }), () => json({ jobs: [], credits_used: 2, url: "u", final_url: "u" })],
      calls: 2,
      ok: true,
      sleeps: [7000],
    },
    { name: "ECONNREFUSED on every attempt stops after maxRetries", handlers: [connRefused], calls: 3, ok: false, err: APIConnectionError },
  ];

  for (const s of scenarios) {
    it(s.name, async () => {
      const brand = mock(...s.handlers);
      const jobs = mock(...s.handlers);
      const b = await brand.client.brand.get("https://a.com").then(() => "ok", (e) => e);
      const j = await jobs.client.jobs.search(params).then(() => "ok", (e) => e);
      expect(jobs.calls).toHaveLength(s.calls);
      expect(jobs.calls).toHaveLength(brand.calls.length);
      if (s.ok) {
        expect(j).toBe("ok");
        expect(b).toBe("ok");
      } else {
        expect(j).toBeInstanceOf(s.err!);
        expect(b).toBeInstanceOf(s.err!);
      }
      if (s.sleeps) expect(jobs.sleeps).toEqual(s.sleeps);
      // a retry resends the identical body
      for (const c of jobs.calls) expect(body(c)).toEqual(params);
    });
  }

  it("timeout is not retried", async () => {
    let n = 0;
    const client = new Spicrawl({
      apiKey: "k",
      baseURL: "https://api.test",
      timeoutMs: 20,
      fetch: (_u, init) =>
        new Promise((_res, rej) => {
          n++;
          init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    });
    await expect(client.jobs.search(params)).rejects.toBeInstanceOf(APITimeoutError);
    expect(n).toBe(1);
  });

  it("a 503 on page 2 is not retried and throws after page 1's items", async () => {
    const { client, calls } = mock(
      () => json({ jobs: [job("a")], next_cursor: "c1", credits_used: 2 }),
      () => problem(503, "ERR::INTERNAL::UNAVAILABLE", { retryable: true }),
    );
    const got: string[] = [];
    const err = await (async () => {
      for await (const j of client.jobs.search(params)) got.push(j.id);
    })().catch((e) => e);
    expect(got).toEqual(["a"]);
    expect(err).toBeInstanceOf(InternalServerError);
    expect(calls).toHaveLength(2);
  });

  it("per-request maxRetries is honoured on every page", async () => {
    const { client, calls } = mock(connRefused);
    await expect(client.jobs.search(params, { maxRetries: 0 })).rejects.toBeInstanceOf(APIConnectionError);
    expect(calls).toHaveLength(1);
  });
});

describe("jobs: types", () => {
  it("client.jobs is a Jobs resource whose search returns a typed PagePromise", () => {
    const { client } = mock(() => json({ jobs: [], credits_used: 2 }));
    const r: Jobs = client.jobs;
    expect(typeof r.search).toBe("function");
    // Compile-time only (checked by `npm run typecheck`, which includes test/); never called.
    const _typeOnly = async () => {
      const p: PagePromise<JobPosting, JobSearchResponse, JobSearchParams> = client.jobs.search({ title: "x" });
      const page = await p;
      const credits: number = page.body.credits_used;
      const cursor: string | undefined = page.body.next_cursor;
      const apply: string = page.data[0]!.apply_url;
      // @ts-expect-error unknown keys are rejected (the API answers 400 to them)
      client.jobs.search({ title: "x", keyword: "designer" });
      // @ts-expect-error an unknown key alone is rejected too
      client.jobs.search({ remote: true });
      // @ts-expect-error workplace is an enum
      client.jobs.search({ workplace: ["anywhere"] });
      // @ts-expect-error platforms is an enum
      client.jobs.search({ platforms: ["indeed"] });
      // @ts-expect-error status is an enum
      client.jobs.search({ status: "all" });
      // @ts-expect-error limit is a number
      client.jobs.search({ limit: "50" });
      return [credits, cursor, apply];
    };
    expect(typeof _typeOnly).toBe("function");
  });
});
