import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, carriedCost, largeRead, parseClaude, parseCodex, priceOf } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
let step = 0;
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
// File text with a marker that must never reach the parse cache.
const file = (lines: number) => Array.from({ length: lines }, (_, i) => `export const value${i} = "FILE-MARKER-${i}";`).join("\n");
const BIG = file(2_000);
const SMALL = file(40);

const write = (dir: string, name: string, lines: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};

/** Claude Code: a tool call in one assistant step, its result in the next user line. */
const tool = (name: string, input: object, out: string, usage: object = {}) => {
  const id = `t${step}`;
  return [
    {
      type: "assistant",
      timestamp: ts(),
      message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name, input }], usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0, ...usage } },
    },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: out }] } },
  ];
};
const read = (p: string, out: string, extra: object = {}) => tool("Read", { file_path: p, ...extra }, out);
const idle = (n: number) => Array.from({ length: n }, () => tool("Bash", { command: "true" }, "")).flat();

describe("FIN_LARGE_READ", () => {
  it("cost: one cache write, then a cache read per step; the 1-hour write tier costs 2× input", () => {
    const p = priceOf("claude-sonnet-5-5").price; // input 2, cache write 2.5, cache read 0.1 per MTok
    expect(carriedCost(1_000_000, 0, p)).toBeCloseTo(2.5);
    expect(carriedCost(1_000_000, 10, p)).toBeCloseTo(2.5 + 10 * 0.1);
    expect(carriedCost(1_000_000, 10, p, 1)).toBeCloseTo(4 + 10 * 0.1);
    expect(carriedCost(1_000_000, 10, p, 0.5)).toBeCloseTo(3.25 + 10 * 0.1);
  });

  it("Claude Code: ranks the large whole-file read first; repeats, small reads and compaction are handled", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-lr-"));
    const f = write(dir, "s.jsonl", [
      ...read("/r/src/small.ts", SMALL),
      ...read("/r/src/big.ts", BIG),
      ...read("/r/src/big.ts", BIG), // a repeat: FIN_REPEATED_READ's, not counted again here
      ...idle(5),
      ...read("/r/src/late.ts", BIG), // as large, but stays fewer steps
      ...idle(2),
      { type: "system", subtype: "compact_boundary", timestamp: ts() }, // both leave context here
      ...idle(10),
    ]);
    const s = await parseClaude(f);
    expect(s.largeReads.map((r) => r.path)).toEqual(["/r/src/big.ts", "/r/src/late.ts"]);
    expect(s.largeReads[0]!.tokens).toBeGreaterThan(5_000);
    expect(s.largeReads.map((r) => r.steps)).toEqual([9, 2]); // until the compaction, not the session end
    expect(s.reads.map((r) => r.repeats)).toEqual([1]);
    expect(JSON.stringify(s)).not.toContain("FILE-MARKER");

    const [finding] = largeRead.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 5_000, keepTokens: 1_000 });
    expect(finding).toMatchObject({ ruleId: "FIN_LARGE_READ", files: ["src/big.ts", "src/late.ts"], data: { reads: 2, files: 2, sessions: 1, worstFile: "src/big.ts", worstReads: 1 } });
    expect(finding!.monthlySavingsUsd).toBeGreaterThan(0);
    expect(largeRead.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 50_000, keepTokens: 1_000 })).toEqual([]);
  });

  it("prices 1-hour cache writes from the session's usage", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-lr-"));
    const lines = (w1h: number) => [...tool("Read", { file_path: "/r/a.ts" }, BIG, { cache_creation_input_tokens: 20_000, cache_creation: { ephemeral_1h_input_tokens: w1h } }), ...idle(3)];
    const short = await parseClaude(write(dir, "a.jsonl", lines(0)));
    const long = await parseClaude(write(dir, "b.jsonl", lines(20_000)));
    expect(long.cacheWrite1h).toBe(20_000);
    const usd = (s: typeof short) => largeRead.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 5_000, keepTokens: 1_000 })[0]!.monthlySavingsUsd!;
    expect(usd(long)).toBeGreaterThan(usd(short));
  });

  it("Codex: a large `cat` and a narrow `sed -n` read; only the large one is reported", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-lr-"));
    const call = (id: string, cmd: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call", name: "shell", call_id: id, arguments: JSON.stringify({ command: ["bash", "-lc", cmd], workdir: "/r" }) } });
    const out = (id: string, text: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: text }) } });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const f = write(dir, "rollout-c.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      call("a", "sed -n '1,40p' src/a.ts"), out("a", SMALL), tokens(1),
      call("b", "cat src/b.ts"), out("b", BIG), tokens(2),
      tokens(3), tokens(4),
    ]);
    const s = await parseCodex(f);
    expect(s.largeReads.map(({ path: p, steps }) => [p, steps])).toEqual([["/r/src/b.ts", 3]]);
    const [finding] = largeRead.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 5_000, keepTokens: 1_000 });
    expect(finding?.data).toMatchObject({ reads: 1, worstFile: "src/b.ts" });
  });

  it("runs in analyze and keeps file content out of the parse cache on disk", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...read("/r/big.ts", BIG), ...idle(3)]);
    const r = await analyze({ root: "/r", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_LARGE_READ")?.data).toMatchObject({ reads: 1, worstFile: "big.ts" });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"largeReads":[{"path":"/r/big.ts"');
    expect(cache).not.toContain("FILE-MARKER");
  });
});
