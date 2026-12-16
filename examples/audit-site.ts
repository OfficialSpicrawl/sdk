// Audit a site, wait for the report, then print the findings.
// Run: SPICRAWL_API_KEY=spicrawl_live_... npx tsx examples/audit-site.ts
import { Spicrawl } from "@spicrawl/sdk";

const spicrawl = new Spicrawl();

const audit = await spicrawl.audit.start({ url: "https://example.com", preset: "full", max_pages: 10 });
console.log(`started ${audit.id}, at most ${audit.estimate_credits} credits`);

const done = await spicrawl.audit.waitForCompletion(audit.id, {
  pollIntervalMs: 5000,
  onProgress: (a) => console.log(a.status),
});

if (done.status !== "completed" || !done.report) {
  console.log("finished without a report:", done.status, done.error?.code);
} else {
  console.log("findings by severity:", done.report.summary);
  for (const f of done.report.findings) console.log(`[${f.severity}] ${f.title}`, f.evidence[0]?.url ?? "");
  // Not checked is not the same as clean.
  for (const c of done.report.coverage) console.log(`not checked: ${c.source} (${c.status}) ${c.reason}`);
}
