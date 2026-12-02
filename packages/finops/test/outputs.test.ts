import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, largeOutput, outputFamily, parseClaude, parseCodex } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
let step = 0;
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
// Runner output with a marker that must never reach the parse cache.
const lines = (n: number) => Array.from({ length: n }, (_, i) => `✓ src/module${i}.test.ts > renders case ${i} correctly OUTPUT-MARKER-${i}`).join("\n");
const BIG = lines(600); // well above 5,000 tokens
const SMALL = lines(20);

const write = (dir: string, name: string, rows: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, rows.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};

/** Claude Code: a Bash call in one assistant step, its result in the next user line. */
const bash = (command: string, out: string) => {
  const id = `t${step}`;
  return [
    {
      type: "assistant",
      timestamp: ts(),
      message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name: "Bash", input: { command } }], usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 } },
    },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: out }] } },
  ];
};
const ctx = (sessions: Awaited<ReturnType<typeof parseClaude>>[]) => ({ sessions, days: 30, files: [], root: "/r" });
const opts = { minTokens: 5_000, keepTokens: 1_000 };

describe("FIN_LARGE_OUTPUT", () => {
  it("Claude Code: a large test output is reported under test with its size", async () => {
    step = 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-out-"));
    const f = write(dir, "s.jsonl", [
      ...bash("pnpm vitest run 2>&1", BIG),
      ...bash("pnpm vitest run | tail -n 30", SMALL), // trimmed: fine
      ...bash("pnpm install", lines(120)), // install, between floor and threshold
      ...bash("git status", SMALL),
      ...bash("pnpm build", BIG),
      { type: "system", subtype: "compact_boundary", timestamp: ts() },
      ...bash("pnpm build", "ok"),
    ]);
    const s = await parseClaude(f);
    expect(s.outputs.map((o) => [o.family, o.outputs.length, o.command]).sort()).toEqual([
      ["build", 1, "pnpm build"],
      ["install", 1, "pnpm install"],
      ["test", 1, "pnpm vitest run"],
    ]);
    const test = s.outputs.find((o) => o.family === "test")!.outputs[0]!;
    expect(test.tokens).toBeGreaterThan(5_000);
    expect(test.steps).toBe(5 - 1); // arrived after step 1, left at the compaction after step 5
    expect(s.outputs.find((o) => o.family === "build")!.outputs[0]!.steps).toBe(0); // compacted right after it
    expect(JSON.stringify(s)).not.toContain("OUTPUT-MARKER");

    const findings = largeOutput.check(ctx([s]), opts);
    expect(findings.map((x) => x.data.family)).toEqual(["test", "build"]); // costliest first; install is under 5,000
    expect(findings[0]).toMatchObject({ ruleId: "FIN_LARGE_OUTPUT", data: { family: "test", results: 1, sessions: 1, command: "pnpm vitest run", maxTokens: test.tokens, excessTokens: test.tokens - 1_000 } });
    expect(findings[0]!.monthlySavingsUsd).toBeGreaterThan(0);
    expect(findings[1]!.data.carriedTokens).toBe(0);
    expect(largeOutput.check(ctx([s]), { minTokens: 1_000, keepTokens: 500 }).map((x) => x.data.family)).toContain("install");
  });

  it("Codex: shell and exec_command outputs; file reads are left to the read detectors", async () => {
    step = 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-out-"));
    const call = (id: string, args: object, name = "shell") => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call", name, call_id: id, arguments: JSON.stringify(args) } });
    const out = (id: string, text: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: text }) } });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const f = write(dir, "rollout-c.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      call("a", { command: ["bash", "-lc", "cargo test"], workdir: "/r" }), out("a", BIG), tokens(1),
      call("b", { cmd: "npx eslint ." }, "exec_command"), out("b", BIG), tokens(2),
      call("c", { command: ["bash", "-lc", "cat src/big.ts"], workdir: "/r" }), out("c", BIG), tokens(3),
    ]);
    const s = await parseCodex(f);
    expect(s.outputs.map((o) => [o.family, o.command])).toEqual([
      ["test", "cargo test"],
      ["lint", "npx eslint ."],
    ]);
    expect(JSON.stringify(s)).not.toContain("OUTPUT-MARKER");
  });

  it("sorts commands into families", () => {
    const cases: [string, string][] = [
      ["pnpm test", "test"],
      ["npm run test:unit -- --run", "test"],
      ["python -m pytest -x tests/", "test"],
      ["go test ./...", "test"],
      ["make test", "test"],
      ["npm ci", "install"],
      ["pip install -r requirements.txt", "install"],
      ["go get ./...", "install"],
      ["pnpm build", "build"],
      ["tsc -p tsconfig.json", "build"],
      ["./gradlew assemble", "build"],
      ["tsc --noEmit", "lint"],
      ["pnpm lint", "lint"],
      ["cargo clippy -- -D warnings", "lint"],
      ["go vet ./...", "lint"],
      ["git log --stat", "other"],
      ["docker logs api", "other"],
      ["grep -rn build docs", "build"], // shortcut: word matching, the search term counts
    ];
    for (const [cmd, family] of cases) expect(outputFamily(cmd), cmd).toBe(family);
  });

  it("runs in analyze and keeps output out of the parse cache on disk", async () => {
    step = 0;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...bash("pytest", BIG), ...bash("ls", SMALL)]);
    const r = await analyze({ root: "/r", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_LARGE_OUTPUT")?.data).toMatchObject({ family: "test", command: "pytest", results: 1 });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"family":"test"');
    expect(cache).not.toContain("OUTPUT-MARKER");
  });
});
