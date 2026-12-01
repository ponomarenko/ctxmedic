import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, compactionReread, parseClaude, parseCodex } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
let step = 0;
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
// A file body with a marker that must never reach the parse cache.
const BODY = Array.from({ length: 200 }, (_, i) => `export const value${i} = "LOST-BODY-MARKER-${i}";`).join("\n");

const write = (dir: string, name: string, lines: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};

/** Claude Code: a tool call in one assistant step, its result in the next user line. */
const tool = (name: string, input: object, out = BODY) => {
  const id = `t${step}`;
  return [
    {
      type: "assistant",
      timestamp: ts(),
      message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name, input }], usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 } },
    },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: out }] } },
  ];
};
const read = (file: string, extra: object = {}) => tool("Read", { file_path: file, ...extra });
const compact = () => [
  { type: "system", subtype: "compact_boundary", timestamp: ts() },
  { type: "user", isCompactSummary: true, timestamp: ts(), message: { role: "user", content: "summary" } },
];
const ctx = (sessions: Awaited<ReturnType<typeof parseClaude>>[]) => ({ sessions, days: 30, files: [], root: "/repo" });

describe("FIN_COMPACTION_REREAD", () => {
  it("Claude Code: files read before a compaction and again after it", async () => {
    step = 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-compact-"));
    const f = write(dir, "s.jsonl", [
      ...read("/repo/src/api.ts"),
      ...read("/repo/src/db.ts"),
      ...read("/repo/src/edited.ts"),
      ...compact(),
      ...read("/repo/src/api.ts"), // lost to the summary: a re-read
      ...read("/repo/src/api.ts", { offset: 10, limit: 5 }), // the file is back in context: not counted twice
      ...tool("Edit", { file_path: "/repo/src/edited.ts", old_string: "a", new_string: "b" }, "ok"),
      ...read("/repo/src/edited.ts"), // changed since: new information
      ...read("/repo/src/new.ts"), // never read before
      ...compact(),
      ...read("/repo/src/db.ts"), // lost two compactions ago: still a re-read
      ...read("/repo/src/db.ts"), // and this one is FIN_REPEATED_READ's
    ]);
    const s = await parseClaude(f);
    expect(s.compactions).toBe(4); // the boundary and the summary line of each compaction
    expect(s.rereads.map(({ path: p, rereads }) => [p, rereads]).sort()).toEqual([
      ["/repo/src/api.ts", 1],
      ["/repo/src/db.ts", 1],
    ]);
    const api = s.rereads.find((r) => r.path.endsWith("api.ts"))!;
    expect(api.tokens).toBeGreaterThan(1000);
    // Read after step 4, carried until the second compaction after step 8.
    expect(api.carriedTokens).toBe(api.tokens * (8 - 4));
    expect(s.reads.map((r) => [r.path, r.repeats])).toEqual([["/repo/src/db.ts", 1]]);
    expect(JSON.stringify(s)).not.toContain("LOST-BODY-MARKER");

    const [finding] = compactionReread.check(ctx([s]), { minRereads: 1 });
    expect(finding).toMatchObject({ ruleId: "FIN_COMPACTION_REREAD", data: { rereads: 2, files: 2, sessions: 1, compactions: 4 } });
    expect(finding!.files).toEqual(expect.arrayContaining(["src/api.ts", "src/db.ts"]));
    expect(finding!.monthlySavingsUsd).toBeGreaterThan(0);
    expect(compactionReread.check(ctx([s]), { minRereads: 3 })).toEqual([]);
  });

  it("Codex: shell reads, apply_patch and the compacted line", async () => {
    step = 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-compact-"));
    const call = (id: string, cmd: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call", name: "shell", call_id: id, arguments: JSON.stringify({ command: ["bash", "-lc", cmd], workdir: "/repo" }) } });
    const out = (id: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: BODY }) } });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const f = write(dir, "rollout-c.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      call("a", "cat src/a.ts"), out("a"), tokens(1),
      call("b", "sed -n '1,200p' src/b.ts"), out("b"), tokens(2),
      { timestamp: ts(), type: "compacted", payload: { message: "summary" } },
      { timestamp: ts(), type: "response_item", payload: { type: "custom_tool_call", name: "apply_patch", call_id: "p", input: "*** Begin Patch\n*** Update File: /repo/src/b.ts\n*** End Patch" } },
      call("c", "nl -ba src/a.ts"), out("c"), tokens(3), // another range, same lost file: a re-read
      call("d", "cat src/b.ts"), out("d"), tokens(4), // patched since: new information
    ]);
    const s = await parseCodex(f);
    expect(s.rereads.map(({ path: p, rereads }) => [p, rereads])).toEqual([["/repo/src/a.ts", 1]]);
    expect(s.rereads[0]!.carriedTokens).toBe(s.rereads[0]!.tokens * (4 - 2)); // to the session end
    expect(JSON.stringify(s)).not.toContain("LOST-BODY-MARKER");
  });

  it("runs in analyze and keeps file bodies out of the parse cache on disk", async () => {
    step = 0;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...read("/repo/x.ts"), ...compact(), ...read("/repo/x.ts")]);
    const r = await analyze({ root: "/repo", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_COMPACTION_REREAD")?.data).toMatchObject({ rereads: 1, worstFile: "x.ts" });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"rereads":1');
    expect(cache).not.toContain("LOST-BODY-MARKER");
  });
});
