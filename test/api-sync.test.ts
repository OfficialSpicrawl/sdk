import { describe, expect, it } from "vitest";
import { ERROR_CODES, Spicrawl } from "../src/index.js";

function mock(res: unknown) {
  const sent: Array<Record<string, unknown>> = [];
  const client = new Spicrawl({
    apiKey: "spicrawl_test_abc",
    baseURL: "https://api.test",
    fetch: (async (_url: unknown, init: RequestInit) => {
      if (init.body) sent.push(JSON.parse(init.body as string));
      return new Response(JSON.stringify(res), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
  });
  return { client, sent };
}

describe("exclude_hidden", () => {
  it("reaches the body of scrape, crawl and batch items", async () => {
    const { client, sent } = mock({});
    await client.scrape({ url: "https://a.com", exclude_hidden: true });
    await client.crawl.start({ url: "https://a.com", limit: 5, scrape_options: { exclude_hidden: true } });
    await client.batch.create({ items: [{ url: "https://a.com", exclude_hidden: true }] });
    expect(sent[0]!.exclude_hidden).toBe(true);
    expect(sent[1]!.scrape_options).toEqual({ exclude_hidden: true });
    expect(sent[2]!.items).toEqual([{ url: "https://a.com", exclude_hidden: true }]);
  });
});

describe("monitor ignore_patterns", () => {
  it("is sent on create and update, including an empty list", async () => {
    const { client, sent } = mock({});
    await client.monitors.create({ url: "https://a.com", webhook_endpoint_id: "e1", ignore_patterns: ["\\d+"] });
    await client.monitors.update("m1", { ignore_patterns: ["x"] });
    await client.monitors.update("m1", { ignore_patterns: [] });
    expect(sent.map((b) => b.ignore_patterns)).toEqual([["\\d+"], ["x"], []]);
  });

  it("a failed check carries the failure fields", async () => {
    const failed = { outcome: "failed", credits: 0, last_error: "boom", error_code: "ERR::UPSTREAM::TIMEOUT", request_id: "r1" };
    const r = await mock(failed).client.monitors.check("m1");
    expect(r).toMatchObject(failed);
  });
});

describe("map and error codes", () => {
  it("parses a start link", async () => {
    const r = await mock({ links: [{ url: "https://a.com/", source: "start" }] }).client.map({ url: "https://a.com" });
    expect(r.links[0]!.source).toBe("start");
  });

  it("lists the new codes", () => {
    expect(ERROR_CODES).toContain("ERR::REQUEST::RETIRED");
    expect(ERROR_CODES).toContain("ERR::LIMIT::FEATURE_LIMIT_EXCEEDED");
  });
});
