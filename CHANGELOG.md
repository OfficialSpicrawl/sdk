# Changelog

All notable changes to `@spicrawl/sdk` are documented here. This project follows
[Semantic Versioning](https://semver.org/).

## 0.6.0 — 2026-12-25

- **Added:** `exclude_hidden` on `scrape()` / `scrapeRaw()`, batch items and crawl `scrape_options`. It removes text hidden with the `hidden` attribute or inline styles.
- **Added:** monitors take `ignore_patterns` on `create()` and `update()`, and `Monitor` returns it. A failed manual `check()` carries `last_error`, `error_code` and `request_id`.
- **Added:** `ERR::LIMIT::FEATURE_LIMIT_EXCEEDED` (429, retryable) and `ERR::REQUEST::RETIRED` in `ERROR_CODES`. Map links can have `source: "start"`, and crawl page `metadata` has `content_bytes` when the content was cut.
- **Docs:** the `PAGE_MOSTLY_HIDDEN`, `PAGE_INCOMPLETE` and `PAGE_FALLBACK` warnings. A `completed` crawl can carry `error`. A crawl or map that sets neither `js_render` nor `mode` fetches plain first and renders only when needed. The bundled `openapi.yaml` and generated types are refreshed. No existing method changed.
- **Behaviour:** batch items that name no engine now run in `auto` mode and reserve up to 2 credits (server-side; no SDK change needed).

## 0.5.0 — 2026-12-15

- **Added:** audit a website, `client.audit`: `start(params)` (`POST /v1/audit`), `get(id)`, `list({ limit, cursor })`, `cancel(id)` and `waitForCompletion(id, { pollIntervalMs, timeoutMs, onProgress })`. The report lists findings with evidence and a count per severity; it has no verdict and no score, and `coverage` lists what could not be checked. `list()` returns a `PagePromise`: await it for one page, or `for await` it to follow `next_cursor`. Each page fetched is billed as the scrape it is. A third running audit is a `ConflictError`. `start()` is never retried once it may have reached the server.
- **Added:** webhook endpoints can subscribe to `audit.completed` and `audit.failed` (`WebhookEvent`).
- The `Audit`, `AuditCreate`, `AuditCreated`, `AuditReport`, `AuditFinding` and related types are exported. The bundled `openapi.yaml` and generated types are refreshed from the current API spec. No existing method changed.

## 0.4.0 — 2026-12-07

- **Added:** map a site, `client.map(params)` (`POST /v1/map`). It lists a site's URLs at once, filtered with `include_paths` and `exclude_paths`, and returns `links`, `total`, `truncated`, `complete` and `credits_charged`.
- **Added:** crawl a site, `client.crawl`: `start(params)` (`POST /v1/crawl`), `get(id)`, `pages(id, { status, cursor, limit })`, `cancel(id)` and `list()`. `pages()` returns a `PagePromise`: await it for one page, or `for await` it to follow `next_cursor`. `waitForCompletion(id, { pollIntervalMs, timeoutMs, onProgress })` polls until the crawl is `completed`, `failed` or `cancelled`. A third running crawl is a `ConflictError`.
- **Added:** crawl `scrape_options` take `links: true` (each done page has `links`, absolute URLs) and `response_format: "json"`. `CrawlPage` gains `links`, `metadata.title`, `metadata.description`, `metadata.lang`, `metadata.canonical` and `metadata.content_truncated` (content is capped at 1 MiB).
- **Added:** webhook endpoints can subscribe to `crawl.started`, `crawl.page`, `crawl.completed` and `crawl.failed` (`WebhookEvent`).
- The `MapRequest`, `MapResponse`, `CrawlCreate`, `Crawl`, `CrawlPage` and related types are exported. The bundled `openapi.yaml` and generated types cover the new endpoints. No existing method changed.

## 0.3.0 — 2026-12-03

- **Added:** job search, `client.jobs.search(params)` (`POST /v1/jobs/search`). Await it for one page of postings (`page.data`, with `page.body.credits_used` and `next_cursor`), or `for await` it to walk every posting across pages. It costs 2 credits per page, plus 5 per posting that gets contacts with `find_contacts`. The `JobSearchParams`, `JobSearchResponse` and `JobPosting` types are exported.
- Bundled `openapi.yaml` and generated types now include the `companies`, `posting_id` and `first_seen_within` filters and the `company_matches` and `matches_without_date_filters` response fields.

## 0.2.3 — 2026-11-28

Fixed the request-body example.

- **Fixed:** the request-body example used `scrape()`, which fails on JSON APIs (`ERR::EXTRACT::FAILED`). It now uses `scrapeRaw()` with `response_format: "html"`.

## 0.2.2 — 2026-11-28

Report failed requests.

- **Feedback** (`client.feedback({ requestId, rating, kind, impact, intent, comment, agent })`): `POST /v1/feedback`. `rating` defaults to `"down"`. It returns `feedbackId`, `alreadySubmitted`, `creditsRefunded` and `refundCapReached`. A thumbs-down on a charged request refunds its credits, up to a daily cap.
- **Errors:** `SpicrawlError` has `feedbackUrl` and an `isReportable` getter (true when the failure carries a `feedbackUrl`). `requestId` is read from the problem body, then from `X-Request-Id`.
- The `FeedbackParams` and `FeedbackResult` types are exported.
- **Request bodies:** `scrape({ method: "POST", body, custom_headers })` sends a body to the target. `body` is a JSON object or array (sent as JSON) or a string (sent as-is, with `Content-Type` set in `custom_headers`). It needs a `method` of `POST`, `PUT`, `PATCH` or `DELETE` and plain fetch (no `js_render`, `stealth` or other browser options). The workspace must have it enabled; it is not accepted on batch items. See https://docs.spicrawl.com/guides/post-requests.
- **Errors:** `SpicrawlError` has `fix`, the corrected request the platform builds for some failures (for example `method` added for a body). It is undefined when the platform sends none. The new codes (`ERR::AUTH::BODY_NOT_ENABLED`, `ERR::AUTH::BODY_PAUSED`, `ERR::REQUEST::BODY_*`, `ERR::LIMIT::BODY_RATE_LIMITED`) are in `ERROR_CODES`.

## 0.2.1 — 2026-11-25

Brand, webhooks and monitors.

- **Brand assets** (`client.brand.get(url, { include, screenshot })`): a site's identity, logos, icons, colors, fonts, images, videos and social links from one rendered page load. Links only.
- **Webhooks** (`client.webhooks`): `create` (returns the signing `secret` once), `list`, `get`, `update`, `delete`, `test`, `rotateSecret` and `deliveries`.
- **Signature check:** `verifyWebhookSignature(rawBody, header, secret, { toleranceSeconds, now })` returns a boolean. It is synchronous and uses `node:crypto`.
- **Monitors** (`client.monitors`): `create`, `list`, `get`, `update`, `delete`, `check`, `changes` and `pages`. A monitor watches one page or, with `scope: "site"`, a whole site; `pages()` pages through the tracked pages.
- The bundled `openapi.yaml` and the generated types cover the new endpoints. No existing method changed.

## 0.2.0 — 2026-11-23

- **Partner accounts** (`client.partner`) for platforms that resell Spicrawl: `summary()`, `balance()`, `usage()`; `users` (`list` with paging, `create`, `get`, `update`, `suspend`, `reactivate`, `setTier`, `giveCredits`, `usage`); and `tiers` (`list`, `create`, `update`, `delete`). `create` returns the user's API key, a credential: store it, do not log it.
- `users.giveCredits()` sends an idempotency key, generated when you do not pass one and returned as `idempotency_key`. The SDK retries it with the same key, so a retry cannot move credits twice.
- `client.key()` returns what the calling key is (`GET /v1/key`).
- Workspaces accept a `display_name`, set on create or with `users.update()`.
- Retry policy for the new methods: PUT is retried like GET; PATCH is retried only on 429 and on connections that never opened. Existing GET, POST and DELETE behaviour is unchanged.
- `ERR::LIMIT::PARTNER_WORKSPACE_LIMIT` is in `ERROR_CODES`. A `Retry-After` over 60 seconds is thrown, not slept, as before.
- README, the bundled `openapi.yaml` copy and the generated types no longer name browser engines. Screenshots and PDFs need no `engine` argument: rendering is chosen automatically, and `engine` and `headless` are deprecated and ignored by the API. The `engine` request type is now `string` instead of an engine enum. No runtime change.

## 0.1.3 — 2026-10-05

- The repository moved to https://github.com/OfficialSpicrawl/sdk; the npm page links it and the provenance attestation is tied to it. No API changes.
- README rewritten: one section per public method with snippets that typecheck against the SDK, the error classes and the retry and timeout rules as implemented, a runtime table, Anthropic and OpenAI tool-calling examples, "SDK vs CLI vs MCP vs REST" guidance and an FAQ.
- **Docs fix:** the README said cache hits cost 0 credits. A cache hit is billed at the price of the fetch that stored it, as the API documents.
- Package description, keywords and homepage updated. No code change.

## 0.1.2 — 2026-09-30

- The source is public at https://github.com/OfficialSpicrawl/sdk, and the npm page links it (`repository`, `bugs`). Releases are published from that repo's CI with an npm provenance attestation.
- `_meta.creditsRemaining`: the `X-Credits-Remaining` header, your organization's monthly allowance left after the call (after the hold, on a batch submit, append or retry), in whole credits. `null` when the organization has no monthly limit or the API did not send it.
- The docs moved to the root of their own host: https://docs.spicrawl.com/… (no `/docs` segment). The README and package page link there; old `https://docs.spicrawl.com/docs/…` links redirect. No code change: `SpicrawlError.docUrl` is whatever the API sends.
- README: repo, API-key and changelog links; a "Use with AI agents" section; a typed JSON Schema extraction example; the runnable examples linked. AI extraction (`ai_extract`) is marked coming soon, as it is in the API docs.
- Package description and keywords rewritten for npm search.

## 0.1.1 — 2026-09-28

- **Fix:** the default API host is `https://api.spicrawl.com`. 0.1.0 defaulted to the same name under `.dev`, which does not exist; set `baseURL` or `SPICRAWL_BASE_URL` if you are on 0.1.0.
- Docs links in the README and package page point at https://docs.spicrawl.com/docs/…; the old paths without `/docs` returned 404.

## 0.1.0 — 2026-09-26

- Republished after the earlier releases were removed from npm (npm never reuses a version number).

## 0.0.2 — 2026-09-25

- The npm page links to the docs at https://docs.spicrawl.com and no longer links the private source repository.

## 0.0.1 — 2026-09-25

First public release of the official Spicrawl SDK for JavaScript and TypeScript.

- `Spicrawl` client with zero runtime dependencies (native `fetch`, Node.js >= 18), dual ESM + CJS builds and bundled type definitions.
- `scrape()` returns the typed JSON envelope; `scrapeRaw()` returns html / markdown / text as a string and pdf as an `ArrayBuffer`.
- Resources: `batch` (create, get, list, cancel, retry, close, append, results, resultsPage, taskContent, waitForCompletion), `sessions` (create, get, list, delete, release, context), `requests` (list, get), `usage` (get, summary, reconciliation), and `browser` (token, connectURL — coming soon).
- List methods return pages that are also async-iterable across every page, for both cursor (`next_cursor`) and keyset (`before` / `before_id`) pagination.
- Response metadata (request id, credits charged, rate limit, engine, cache state, target status, warnings) on a non-enumerable `_meta`.
- Typed error hierarchy (`SpicrawlError` and subclasses) carrying the platform's `code`, `retryable`, `diagnostics` and `requestId`.
- Billing-safe retries: GET/DELETE retry on connection errors, 408, 429 and retryable 5xx; POST retries only on 429 and on connections that never opened.
- Types generated from the OpenAPI spec with `openapi-typescript`.
