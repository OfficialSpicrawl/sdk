import { APITimeoutError } from "../errors.js";
import type { RequestOptions, Transport } from "../core.js";
import { PagePromise } from "../pagination.js";
import type {
  Crawl as CrawlJob,
  CrawlCreate,
  CrawlCreated,
  CrawlList,
  CrawlPage,
  CrawlPageList,
  CrawlPagesParams,
  CrawlStatus,
  WithMeta,
} from "../types.js";

export const TERMINAL_CRAWL_STATUSES: readonly CrawlStatus[] = ["completed", "failed", "cancelled"];

export interface CrawlWaitOptions {
  /** Delay between polls. Default 3000 ms. */
  pollIntervalMs?: number;
  /** Give up after this long (throws APITimeoutError). Default: wait forever. */
  timeoutMs?: number;
  /** Called with the crawl after every poll. */
  onProgress?: (crawl: WithMeta<CrawlJob>) => void;
  signal?: AbortSignal;
}

const enc = encodeURIComponent;

/** Crawl a whole site in the background: `/v1/crawl`. (`client.map()` lists a site's URLs.) */
export class Crawl {
  constructor(private readonly t: Transport) {}

  /**
   * Start a crawl (`POST /v1/crawl`, answers 202). Nothing is charged at start. Not idempotent:
   * a repeat starts a second crawl, so this call is never retried after it may have reached the
   * server. At most 2 crawls run at once; a third is a `ConflictError`.
   */
  start(body: CrawlCreate, opts?: RequestOptions): Promise<WithMeta<CrawlCreated>> {
    return this.t.json({ method: "POST", path: "/v1/crawl", body }, opts);
  }

  /** Get a crawl, its per-status `counts` and credits used. It carries no page content. */
  get(crawlId: string, opts?: RequestOptions): Promise<WithMeta<CrawlJob>> {
    return this.t.json({ method: "GET", path: `/v1/crawl/${enc(crawlId)}` }, opts);
  }

  /**
   * The crawl's pages in discovery order, readable while it runs. Await for one page or
   * `for await` for every page, following `next_cursor`. `content` is set on `done` pages
   * for 72 hours after the crawl finishes.
   */
  pages(crawlId: string, params: CrawlPagesParams = {}, opts?: RequestOptions): PagePromise<CrawlPage, CrawlPageList, CrawlPagesParams> {
    return new PagePromise(async (p: CrawlPagesParams) => {
      const body = await this.t.json<CrawlPageList>({ method: "GET", path: `/v1/crawl/${enc(crawlId)}/pages`, query: p }, opts);
      return {
        items: body.data ?? [],
        body,
        meta: body._meta,
        next: body.next_cursor ? { ...p, cursor: body.next_cursor } : null,
      };
    }, params);
  }

  /** Stop a running crawl and return it. Queued pages become `cancelled` and are not billed. */
  cancel(crawlId: string, opts?: RequestOptions): Promise<WithMeta<CrawlJob>> {
    return this.t.json({ method: "POST", path: `/v1/crawl/${enc(crawlId)}/cancel` }, opts);
  }

  /** Your 20 most recent crawls, newest first, without pages. Not paginated. */
  list(opts?: RequestOptions): Promise<WithMeta<CrawlList>> {
    return this.t.json({ method: "GET", path: "/v1/crawl" }, opts);
  }

  /** Poll until the crawl is `completed`, `failed` or `cancelled`, and return it. */
  async waitForCompletion(crawlId: string, options: CrawlWaitOptions = {}): Promise<WithMeta<CrawlJob>> {
    const interval = options.pollIntervalMs ?? 3000;
    const deadline = options.timeoutMs !== undefined ? Date.now() + options.timeoutMs : Infinity;
    for (;;) {
      const crawl = await this.get(crawlId, { signal: options.signal });
      options.onProgress?.(crawl);
      if (TERMINAL_CRAWL_STATUSES.includes(crawl.status)) return crawl;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new APITimeoutError(`Crawl ${crawlId} still ${crawl.status} after ${options.timeoutMs} ms`);
      }
      await this.t.sleep(Math.min(interval, remaining), options.signal);
    }
  }
}
