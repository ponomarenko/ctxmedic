import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, changesWorkspace, normalizeCommand, parseClaude, parseCodex, repeatedCommand } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
let step = 0;
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
// Test output with a marker that must never reach the parse cache.
const OUTPUT = Array.from({ length: 120 }, (_, i) => `✓ test ${i} passes OUTPUT-MARKER-${i}`).join("\n");

const write = (dir: string, name: string, lines: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};

/** Claude Code: a tool call in one assistant step, its result in the next user line. */
const tool = (name: string, input: object, out = OUTPUT, error = false) => {
  const id = `t${step}`;
  return [
    {
      type: "assistant",
      timestamp: ts(),
      message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name, input }], usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 } },
    },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: out, is_error: error }] } },
  ];
};
const bash = (command: string, out = OUTPUT, error = false) => tool("Bash", { command }, out, error);

describe("FIN_REPEATED_COMMAND", () => {
  it("Claude Code: four identical test runs are one finding with count 4", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-cmd-"));
    const f = write(dir, "s.jsonl", [
      ...bash("pnpm test"),
      ...bash("pnpm  test 2>&1 | tail -n 40"), // same command: spacing, 2>&1 and the tail do not matter
      ...bash("pnpm test", OUTPUT, true), // a failing run repeated without a change still counts
      ...bash("pnpm test | head -20"),
      // The normal loop: run, edit, run again. Not a repeat.
      ...bash("pnpm build"),
      ...tool("Edit", { file_path: "/r/a.ts", old_string: "a", new_string: "b" }, "ok"),
      ...bash("pnpm build"),
      ...bash("prettier --write src"), // changes files
      ...bash("pnpm build"),
    ]);
    const s = await parseClaude(f);
    expect(s.commands.map(({ command, runs, streak, repeats }) => [command, runs, streak, repeats])).toEqual([["pnpm test", 4, 4, 3]]);
    expect(s.commands[0]!.wastedTokens).toBeGreaterThan(1000);
    expect(JSON.stringify(s)).not.toContain("OUTPUT-MARKER");

    const findings = repeatedCommand.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minRuns: 3, maxFindings: 5 });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ ruleId: "FIN_REPEATED_COMMAND", data: { command: "pnpm test", count: 4, repeats: 3, sessions: 1 } });
    expect(findings[0]!.message).toContain("`pnpm test` ran 4 times in a row");
    expect(repeatedCommand.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minRuns: 5, maxFindings: 5 })).toEqual([]);
  });

  it("Codex: the same, with shell calls and apply_patch; file reads are left to FIN_REPEATED_READ", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-cmd-"));
    const call = (id: string, cmd: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call", name: "shell", call_id: id, arguments: JSON.stringify({ command: ["bash", "-lc", cmd], workdir: "/r" }) } });
    const out = (id: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: OUTPUT }) } });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const f = write(dir, "rollout-c.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      ...["a", "b", "c", "d"].flatMap((id, i) => [call(id, "npm test"), out(id), tokens(i + 1)]),
      { timestamp: ts(), type: "response_item", payload: { type: "custom_tool_call", name: "apply_patch", call_id: "p", input: "*** Begin Patch\n*** Update File: a.ts\n*** End Patch" } },
      call("e", "npm test"), out("e"), tokens(5), // after the patch: new information
      call("r1", "cat src/a.ts"), out("r1"), call("r2", "cat src/a.ts"), out("r2"), // a read, not a command
    ]);
    const s = await parseCodex(f);
    expect(s.commands.map(({ command, runs, streak }) => [command, runs, streak])).toEqual([["npm test", 5, 4]]);
    expect(s.reads.map((r) => r.repeats)).toEqual([1]);
    expect(JSON.stringify(s)).not.toContain("OUTPUT-MARKER");
  });

  it("normalizes commands and recognizes the ones that change files", () => {
    expect(normalizeCommand("  npm   run test  2>&1 | tail -n 30 | head -5 ")).toBe("npm run test");
    expect(normalizeCommand("rg foo src | wc -l")).toBe("rg foo src | wc -l"); // a filter, not a view
    for (const c of ["sed -i 's/a/b/' x", "git checkout main", "pnpm add zod", "eslint --fix .", "echo x > out.txt", "rm -rf dist", "mkdir -p build"]) expect(changesWorkspace(c), c).toBe(true);
    for (const c of ["pnpm test", "git status", "git log --oneline", "ls -la", "rg -w foo", "npm test 2>&1"]) expect(changesWorkspace(c), c).toBe(false);
  });

  it("stays fast on hostile commands", () => {
    const start = performance.now();
    for (const c of [" ".repeat(50_000) + "x", "|".repeat(20_000), "git " + "\t".repeat(50_000) + "y", "a" + ">".repeat(30_000)]) {
      normalizeCommand(c);
      changesWorkspace(c);
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("runs in analyze and keeps output out of the parse cache on disk", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...bash("go test ./..."), ...bash("go test ./..."), ...bash("go test ./...")]);
    const r = await analyze({ root: "/r", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_REPEATED_COMMAND")?.data).toMatchObject({ command: "go test ./...", count: 3 });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"command":"go test ./..."');
    expect(cache).not.toContain("OUTPUT-MARKER");
  });
});
