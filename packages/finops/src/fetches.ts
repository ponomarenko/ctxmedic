import { countTokens, redactSecrets } from "@ctxmedic/core";
import { ContextWindow, type Copy } from "./window.js";

/**
 * The same URL fetched again in one session (FIN_REPEATED_FETCH, #74, ADR-044). Like the other trackers, only
 * aggregates leave the parser: the URL without its query values (secrets redacted, shortened) and token counts;
 * page content is never kept.
 */
export interface UrlFetches {
  url: string;
  fetches: number;
  /** Fetches after the first while the earlier copy was still in context. */
  repeats: number;
  /** Tokens the repeats put into context again (0 where the log does not record the result, as in Codex). */
  wastedTokens: number;
  /** Repeated tokens times the steps they stay in context: until the next compaction or the end of the session. */
  carriedTokens: number;
}

export const MAX_URLS_PER_SESSION = 20;
const MAX_URL_CHARS = 200;

/**
 * One key per page: host lowercased, default port, fragment and trailing slash dropped, http and https alike
 * (Claude Code's WebFetch upgrades http). The query stays: it can select another page.
 */
export function normalizeUrl(raw: string): string | undefined {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return;
  return `${u.host}${u.pathname.replace(/\/+$/, "")}${u.search}`;
}

/** What may be stored: query values can hold tokens that secret patterns miss, so only `?…` marks a query. */
const shown = (key: string) => {
  const q = key.indexOf("?");
  const safe = redactSecrets(`https://${q < 0 ? key : `${key.slice(0, q)}?…`}`);
  return safe.length > MAX_URL_CHARS ? `${safe.slice(0, MAX_URL_CHARS - 1)}…` : safe;
};

export class FetchTracker {
  private pending = new Map<string, string>();
  private urls = new Map<string, { fetches: number; repeats: Copy[] }>();
  /** URLs fetched since the last compaction: a fetch after compaction replaces content the summary dropped. */
  private seen = new Set<string>();
  private context = new ContextWindow();

  call(id: string, url: string) {
    const key = normalizeUrl(url);
    if (key) this.pending.set(id, key);
  }

  /** A fetch's result. A failed fetch brought no page, so retrying it is no repeat. */
  result(id: string, text: string, step: number, failed = false) {
    const key = this.pending.get(id);
    if (key === undefined) return;
    this.pending.delete(id);
    if (failed) return;
    const u = this.urls.get(key) ?? { fetches: 0, repeats: [] };
    u.fetches++;
    if (this.seen.has(key)) u.repeats.push(this.context.copy(countTokens(text), step));
    this.seen.add(key);
    this.urls.set(key, u);
  }

  compacted(step: number) {
    this.seen.clear();
    this.context.compacted(step);
  }

  finish(totalSteps: number): UrlFetches[] {
    return [...this.urls]
      .filter(([, u]) => u.repeats.length)
      .map(([key, u]) => ({
        url: shown(key),
        fetches: u.fetches,
        repeats: u.repeats.length,
        wastedTokens: u.repeats.reduce((n, c) => n + c.tokens, 0),
        carriedTokens: this.context.carried(u.repeats, totalSteps),
      }))
      .sort((a, b) => b.wastedTokens - a.wastedTokens || b.repeats - a.repeats || a.url.localeCompare(b.url))
      .slice(0, MAX_URLS_PER_SESSION);
  }
}
