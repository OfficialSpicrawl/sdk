export {
  Spicrawl,
  type FeedbackParams,
  type FeedbackResult,
  type ScrapeParams,
  type ScrapeRawResult,
} from "./client.js";
export {
  USER_AGENT,
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES,
  type ClientOptions,
  type RequestOptions,
  type FetchLike,
} from "./core.js";
export {
  SpicrawlError,
  BadRequestError,
  AuthenticationError,
  InsufficientCreditsError,
  PermissionDeniedError,
  NotFoundError,
  ConflictError,
  GoneError,
  RateLimitError,
  InternalServerError,
  APIConnectionError,
  APITimeoutError,
  isSpicrawlError,
} from "./errors.js";
export { Page, PagePromise } from "./pagination.js";
export {
  TERMINAL_BATCH_STATUSES,
  type BatchResultsPage,
  type WaitForCompletionOptions,
} from "./resources/batch.js";
export {
  TERMINAL_CRAWL_STATUSES,
  type CrawlWaitOptions,
} from "./resources/crawl.js";
export {
  TERMINAL_AUDIT_STATUSES,
  type AuditWaitOptions,
} from "./resources/audit.js";
export type { Audit as AuditResource } from "./resources/audit.js";
export type { Crawl as CrawlResource } from "./resources/crawl.js";
export type { Batch } from "./resources/batch.js";
export type { Sessions } from "./resources/sessions.js";
export type { Requests } from "./resources/requests.js";
export type { Usage } from "./resources/usage.js";
export type { Browser } from "./resources/browser.js";
export type { Partner, PartnerUsers, PartnerTiers, GiveCreditsParams } from "./resources/partner.js";
export type { Brand, BrandOptions } from "./resources/brand.js";
export type { Webhooks, VerifyWebhookOptions } from "./resources/webhooks.js";
export { verifyWebhookSignature } from "./resources/webhooks.js";
export type { Jobs } from "./resources/jobs.js";
export type { Monitors } from "./resources/monitors.js";
export { ERROR_CODES } from "./types.js";
export type * from "./types.js";
export type { components, operations, paths } from "./generated/openapi.js";
export { VERSION } from "./version.js";
