import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, parseClaude, parseCodex, patchedFiles, repeatedRead, shellRead } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
const ts = (i: number) => new Date(now.getTime() - 3_600_000 + i * 1000).toISOString();
// A file body with a marker that must never reach the parse cache.
const BODY = Array.from({ length: 200 }, (_, i) => `export const value${i} = "SECRET-BODY-MARKER-${i}";`).join("\n");

const write = (dir: string, name: string, lines: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};

/** Claude Code: an assistant step with tool calls, then the user line with their results. */
let step = 0;
const assistant = (calls: { id: string; name: string; input: object }[]) => ({
  type: "assistant",
  timestamp: ts(step),
  message: {
    id: `m${step++}`,
    model: "claude-sonnet-5-5",
    content: calls.map((c) => ({ type: "tool_use", ...c })),
    usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 20_000, cache_creation_input_tokens: 0 },
  },
});
const results = (items: { id: string; text: string; error?: boolean }[]) => ({
  type: "user",
  timestamp: ts(step),
  message: { role: "user", content: items.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: [{ type: "text", text: r.text }], is_error: r.error })) },
});
const read = (id: string, file: string, extra: object = {}) => [assistant([{ id, name: "Read", input: { file_path: file, ...extra } }]), results([{ id, text: BODY }])];

describe("FIN_REPEATED_READ", () => {
  it("Claude Code: three reads with an edit in between are one avoidable repeat", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-reads-"));
    const f = write(path.join(home, "p"), "s.jsonl", [
      ...read("r1", "/repo/src/api.ts"),
      ...read("r2", "/repo/src/api.ts"), // repeat: nothing changed
      assistant([{ id: "e1", name: "Edit", input: { file_path: "/repo/src/api.ts", old_string: "a", new_string: "b" } }]),
      results([{ id: "e1", text: "ok" }]),
      ...read("r3", "/repo/src/api.ts"), // after the edit: new information
      ...read("r4", "/repo/src/api.ts", { offset: 100, limit: 20 }), // another range: not a repeat
      assistant([{ id: "r5", name: "Read", input: { file_path: "/repo/src/other.ts" } }]),
      results([{ id: "r5", text: "no such file", error: true }]), // errors are not reads
      assistant([{ id: "r6", name: "Read", input: { file_path: "/repo/src/other.ts" } }]),
      results([{ id: "r6", text: BODY }]),
      { type: "system", subtype: "compact_boundary", timestamp: ts(step++) },
      ...read("r7", "/repo/src/other.ts"), // after compaction: FIN_COMPACTION_REREAD's case, not a repeat
    ]);
    const s = await parseClaude(f);
    expect(s.reads).toEqual([{ path: "/repo/src/api.ts", reads: 4, repeats: 1, wastedTokens: expect.any(Number), carriedTokens: expect.any(Number) }]);
    expect(s.reads[0]!.wastedTokens).toBeGreaterThan(1000);
    // The repeat arrived after step 2 and left the context at the compaction, after step 7.
    expect(s.reads[0]!.carriedTokens).toBe(s.reads[0]!.wastedTokens * (7 - 2));
    expect(s.rereads.map((r) => [r.path, r.rereads])).toEqual([["/repo/src/other.ts", 1]]);
    // Only aggregates: no tool input or output in what goes to the parse cache.
    expect(JSON.stringify(s)).not.toContain("SECRET-BODY-MARKER");

    const [finding] = repeatedRead.check({ sessions: [s], days: 30, files: [], root: "/repo" }, { minRepeats: 1 });
    expect(finding).toMatchObject({ ruleId: "FIN_REPEATED_READ", files: ["src/api.ts"], data: { repeats: 1, files: 1, sessions: 1, worstFile: "src/api.ts" } });
    expect(finding!.monthlySavingsUsd).toBeGreaterThan(0);
    expect(repeatedRead.check({ sessions: [s], days: 30, files: [], root: "/repo" }, { minRepeats: 2 })).toEqual([]);

    // The same repeat costs more when the session writes the cache at the 1-hour rate (ADR-046).
    const m = s.models["claude-sonnet-5-5"]!;
    const hour = { ...s, models: { "claude-sonnet-5-5": { ...m, cacheWrite: 1000 } }, cacheWrite1h: 1000 };
    const usd = (x: typeof s) => repeatedRead.check({ sessions: [x], days: 1, files: [], root: "/repo" }, { minRepeats: 1 })[0]!.monthlySavingsUsd ?? 0;
    expect(usd(hour)).toBeGreaterThan(usd(s));
  });

  it("Codex: shell reads and apply_patch, same result", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-reads-"));
    const call = (id: string, cmd: string) => ({ timestamp: ts(step++), type: "response_item", payload: { type: "function_call", name: "shell", call_id: id, arguments: JSON.stringify({ command: ["bash", "-lc", cmd], workdir: "/repo" }) } });
    const out = (id: string, text: string) => ({ timestamp: ts(step++), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: text, metadata: { exit_code: 0 } }) } });
    const tokens = (total: number) => ({ timestamp: ts(step++), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: 20_000, cached_input_tokens: 18_000, output_tokens: 10 } } } });
    const f = write(path.join(home, "c"), "rollout-x.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      call("c1", "sed -n '1,200p' src/api.ts"), out("c1", BODY), tokens(1),
      call("c2", "sed -n '1,200p' src/api.ts"), out("c2", BODY), tokens(2), // repeat
      { timestamp: ts(step++), type: "response_item", payload: { type: "custom_tool_call", name: "apply_patch", call_id: "p1", input: "*** Begin Patch\n*** Update File: /repo/src/api.ts\n@@\n-a\n+b\n*** End Patch" } },
      call("c3", "sed -n '1,200p' src/api.ts"), out("c3", BODY), tokens(3), // after the patch
      call("c4", "git status"), out("c4", "clean"), // not a read
    ]);
    const s = await parseCodex(f);
    expect(s.reads.map(({ path: p, reads, repeats }) => [p, reads, repeats])).toEqual([["/repo/src/api.ts", 3, 1]]);
    expect(JSON.stringify(s)).not.toContain("SECRET-BODY-MARKER");
  });

  it("recognizes plain shell reads and patched files", () => {
    expect(shellRead("cat src/a.ts", "/r")).toEqual({ path: "/r/src/a.ts", range: "cat" });
    expect(shellRead("nl -ba src/a.ts | sed -n '1,80p'")).toEqual({ path: "src/a.ts", range: "nl -ba sed -n 1,80p" });
    expect(shellRead("head -n 50 src/a.ts")?.path).toBe("src/a.ts");
    for (const c of ["cat a.ts b.ts", "cat a.ts > b.ts", "rg foo src", "sed -i 's/a/b/' a.ts", "cat $(ls)", "cat a | grep x"]) expect(shellRead(c), c).toBeUndefined();
    expect(patchedFiles("*** Begin Patch\n*** Add File: x.ts\n*** Delete File: /abs/y.ts\n*** End Patch", "/r")).toEqual(["/r/x.ts", "/abs/y.ts"]);
  });

  it("runs in analyze and keeps file bodies out of the parse cache on disk", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    step = 0;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...read("a", "/repo/x.ts"), ...read("b", "/repo/x.ts"), ...read("c", "/repo/x.ts")]);
    const r = await analyze({ root: "/repo", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_REPEATED_READ")?.data).toMatchObject({ repeats: 2, worstFile: "x.ts" });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"repeats":2');
    expect(cache).not.toContain("SECRET-BODY-MARKER");
  });
});
