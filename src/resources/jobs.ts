import type { RequestOptions, Transport } from "../core.js";
import { PagePromise } from "../pagination.js";
import type { JobPosting, JobSearchParams, JobSearchResponse } from "../types.js";

/** Job search: `POST /v1/jobs/search`. */
export class Jobs {
  constructor(private readonly t: Transport) {}

  /**
   * Search Spicrawl's index of job postings, newest first. Await for one page (`page.data` is the
   * postings, `page.body` the raw response with `credits_used`), or `for await` for every posting:
   * pages follow `next_cursor`, and each page is a billed request (2 credits, plus 5 per posting
   * that gets contacts with `find_contacts`). `limit` is 1 to 50 (default 25; 10 at most with
   * `find_contacts`). Without `title`, pass at least one filter or the API answers 400.
   */
  search(params: JobSearchParams = {}, opts?: RequestOptions): PagePromise<JobPosting, JobSearchResponse, JobSearchParams> {
    return new PagePromise(async (p: JobSearchParams) => {
      const body = await this.t.json<JobSearchResponse>({ method: "POST", path: "/v1/jobs/search", body: p }, opts);
      const next = body.next_cursor ? { ...p, cursor: body.next_cursor } : null;
      return { items: body.jobs ?? [], body, meta: body._meta, next };
    }, params);
  }
}
