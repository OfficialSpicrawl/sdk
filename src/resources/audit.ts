import { APITimeoutError } from "../errors.js";
import type { RequestOptions, Transport } from "../core.js";
import { PagePromise } from "../pagination.js";
import type { Audit as AuditJob, AuditCreate, AuditCreated, AuditList, AuditListParams, AuditStatus, WithMeta } from "../types.js";

export const TERMINAL_AUDIT_STATUSES: readonly AuditStatus[] = ["completed", "failed", "cancelled"];

export interface AuditWaitOptions {
  /** Delay between polls. Default 5000 ms. */
  pollIntervalMs?: number;
  /** Give up after this long (throws APITimeoutError). Default: wait forever. An audit stops by itself after 5 minutes. */
  timeoutMs?: number;
  /** Called with the audit after every poll. */
  onProgress?: (audit: WithMeta<AuditJob>) => void;
  signal?: AbortSignal;
}

const enc = encodeURIComponent;

/**
 * Audit a website and its social profiles in the background: `/v1/audit`. The report has no
 * verdict and no score: it lists findings with evidence. Each page fetched is billed as the
 * scrape it is; there is no audit fee.
 */
export class Audit {
  constructor(private readonly t: Transport) {}

  /**
   * Start an audit (`POST /v1/audit`, answers 202). Nothing is charged at start; `estimate_credits`
   * is an upper bound. Not idempotent: a repeat starts a second audit, so this call is never
   * retried after it may have reached the server. A third running audit is a `ConflictError`.
   */
  start(body: AuditCreate, opts?: RequestOptions): Promise<WithMeta<AuditCreated>> {
    return this.t.json({ method: "POST", path: "/v1/audit", body }, opts);
  }

  /**
   * Get an audit. `report` is set only when the audit is `completed`. It lists what was found
   * and, in `coverage`, what could not be checked, which is not the same as clean.
   */
  get(auditId: string, opts?: RequestOptions): Promise<WithMeta<AuditJob>> {
    return this.t.json({ method: "GET", path: `/v1/audit/${enc(auditId)}` }, opts);
  }

  /** Your audits, newest first, without reports. Await for one page or `for await` for every audit, following `next_cursor`. */
  list(params: AuditListParams = {}, opts?: RequestOptions): PagePromise<AuditJob, AuditList, AuditListParams> {
    return new PagePromise(async (p: AuditListParams) => {
      const body = await this.t.json<AuditList>({ method: "GET", path: "/v1/audit", query: p }, opts);
      return {
        items: body.data ?? [],
        body,
        meta: body._meta,
        next: body.next_cursor ? { ...p, cursor: body.next_cursor } : null,
      };
    }, params);
  }

  /** Stop a running audit and return it. A finished audit is a `ConflictError`. Only pages already fetched are billed. */
  cancel(auditId: string, opts?: RequestOptions): Promise<WithMeta<AuditJob>> {
    return this.t.json({ method: "POST", path: `/v1/audit/${enc(auditId)}/cancel` }, opts);
  }

  /** Poll until the audit is `completed`, `failed` or `cancelled`, and return it (with its report once completed). */
  async waitForCompletion(auditId: string, options: AuditWaitOptions = {}): Promise<WithMeta<AuditJob>> {
    const interval = options.pollIntervalMs ?? 5000;
    const deadline = options.timeoutMs !== undefined ? Date.now() + options.timeoutMs : Infinity;
    for (;;) {
      const audit = await this.get(auditId, { signal: options.signal });
      options.onProgress?.(audit);
      if (TERMINAL_AUDIT_STATUSES.includes(audit.status)) return audit;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new APITimeoutError(`Audit ${auditId} still ${audit.status} after ${options.timeoutMs} ms`);
      }
      await this.t.sleep(Math.min(interval, remaining), options.signal);
    }
  }
}
