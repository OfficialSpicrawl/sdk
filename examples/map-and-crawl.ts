// Map a site, crawl it, wait for it, then read the pages.
// Run: SPICRAWL_API_KEY=spicrawl_live_... npx tsx examples/map-and-crawl.ts
import { Spicrawl } from "@spicrawl/sdk";

const spicrawl = new Spicrawl();

const map = await spicrawl.map({ url: "https://example.com", limit: 100 });
console.log(`${map.total} URLs (truncated: ${map.truncated}), ${map.credits_charged} credits`);

const crawl = await spicrawl.crawl.start({
  url: "https://example.com",
  limit: 20,
  max_credits: 50,
  scrape_options: { response_format: "markdown" },
});
console.log(`started ${crawl.id}`);

const done = await spicrawl.crawl.waitForCompletion(crawl.id, {
  pollIntervalMs: 2000,
  onProgress: (c) => console.log(c.status, c.counts),
});
console.log("finished:", done.status, `${done.credits_used} credits`);

for await (const page of spicrawl.crawl.pages(crawl.id, { status: "done" })) {
  console.log(page.url, page.depth, page.content?.length ?? 0);
}
