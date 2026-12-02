import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, normalizeUrl, parseClaude, parseCodex, repeatedFetch } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
let step = 0;
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
// Page text with a marker that must never reach the parse cache.
const PAGE = Array.from({ length: 120 }, (_, i) => `Section ${i}: the API returns PAGE-MARKER-${i}`).join("\n");

const write = (dir: string, name: string, lines: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};

/** Claude Code: a tool call in one assistant step, its result in the next user line. */
const fetch = (url: string, out = PAGE, error = false) => {
  const id = `t${step}`;
  return [
    {
      type: "assistant",
      timestamp: ts(),
      message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name: "WebFetch", input: { url, prompt: "summarize" } }], usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 } },
    },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: out, is_error: error }] } },
  ];
};

describe("FIN_REPEATED_FETCH", () => {
  it("Claude Code: two fetches of one URL are one repeat; failures and compaction do not count", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-fetch-"));
    const f = write(dir, "s.jsonl", [
      ...fetch("https://Docs.example.com/guide/#install"),
      ...fetch("http://docs.example.com/guide/"), // same page: http, case, fragment and trailing slash do not matter
      ...fetch("https://docs.example.com/other"),
      ...fetch("https://api.example.com/v1?token=abc123", "error", true),
      ...fetch("https://api.example.com/v1?token=abc123"), // a retry after a failure is no repeat
      { type: "system", subtype: "compact_boundary", timestamp: ts() },
      ...fetch("https://docs.example.com/other"), // after compaction the first copy is gone
    ]);
    const s = await parseClaude(f);
    expect(s.fetches.map(({ url, fetches, repeats }) => [url, fetches, repeats])).toEqual([["https://docs.example.com/guide", 2, 1]]);
    expect(s.fetches[0]!.wastedTokens).toBeGreaterThan(1000);
    expect(s.fetches[0]!.carriedTokens).toBeGreaterThan(0);
    expect(JSON.stringify(s)).not.toContain("PAGE-MARKER");

    const findings = repeatedFetch.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minRepeats: 1 });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ ruleId: "FIN_REPEATED_FETCH", data: { repeats: 1, urls: 1, sessions: 1, worstUrl: "https://docs.example.com/guide", worstRepeats: 1 } });
    expect(repeatedFetch.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minRepeats: 2 })).toEqual([]);
  });

  it("Codex: web search opening one page twice is one repeat, with no tokens known", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-fetch-"));
    const open = (id: string, url: string, status = "completed") => ({ timestamp: ts(), type: "response_item", payload: { type: "web_search_call", id, status, action: { type: "open_page", url } } });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const f = write(dir, "rollout-c.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      open("a", "https://docs.example.com/api"), tokens(1),
      { timestamp: ts(), type: "response_item", payload: { type: "web_search_call", id: "s", status: "completed", action: { type: "search", query: "x" } } },
      open("b", "https://docs.example.com/api?v=2"), tokens(2), // another query is another page
      open("c", "https://docs.example.com/api"), tokens(3),
    ]);
    const s = await parseCodex(f);
    expect(s.fetches).toEqual([{ url: "https://docs.example.com/api", fetches: 2, repeats: 1, wastedTokens: 0, carriedTokens: 0 }]);
  });

  it("normalizes URLs and keeps query values out of what is stored", async () => {
    expect(normalizeUrl("HTTPS://Example.com:443/a/b/#x")).toBe("example.com/a/b");
    expect(normalizeUrl("https://example.com/a?b=1")).toBe("example.com/a?b=1");
    expect(normalizeUrl("file:///etc/passwd")).toBeUndefined();
    expect(normalizeUrl("not a url")).toBeUndefined();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-fetch-"));
    const s = await parseClaude(write(dir, "s.jsonl", [...fetch("https://api.example.com/x?key=SECRET-VALUE"), ...fetch("https://api.example.com/x?key=SECRET-VALUE")]));
    expect(s.fetches.map((x) => x.url)).toEqual(["https://api.example.com/x?…"]);
    expect(JSON.stringify(s)).not.toContain("SECRET-VALUE");
  });

  it("runs in analyze and keeps page content out of the parse cache on disk", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...fetch("https://docs.example.com/a"), ...fetch("https://docs.example.com/a")]);
    const r = await analyze({ root: "/r", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_REPEATED_FETCH")?.data).toMatchObject({ repeats: 1, worstUrl: "https://docs.example.com/a" });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"url":"https://docs.example.com/a"');
    expect(cache).not.toContain("PAGE-MARKER");
  });
});
