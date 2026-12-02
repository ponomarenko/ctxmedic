import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { corpusMarkdown, corpusReport, loadSessions } from "@ctxmedic/finops";

const start = Date.parse("2026-11-01T00:00:00Z");
let step = 0;
const ts = () => new Date(start + step * 60_000).toISOString();
const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 };
const FILE = Array.from({ length: 2_000 }, (_, i) => `export const v${i} = "SECRET-CONTENT-${i}";`).join("\n");

/** Claude Code: one large read of a file at a private path, then some steps. */
const session = (file: string, steps: number) => {
  const id = `t${step}`;
  return [
    { type: "assistant", timestamp: ts(), message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name: "Read", input: { file_path: file } }], usage } },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: FILE }] } },
    ...Array.from({ length: steps }, () => ({ type: "assistant", timestamp: ts(), message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "text", text: "ok" }], usage } })),
  ];
};

describe("corpus report (#78)", () => {
  it("counts per-session hits and corpus savings on any CTXMEDIC_HOME, with no session content", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-corpus-"));
    process.env.CTXMEDIC_HOME = home;
    const dir = path.join(home, ".claude/projects/p");
    fs.mkdirSync(dir, { recursive: true });
    const write = (name: string, lines: unknown[]) => fs.writeFileSync(path.join(dir, name), lines.map((l) => JSON.stringify(l)).join("\n"));
    write("a.jsonl", session("/private/client-x/big.ts", 5));
    write("b.jsonl", session("/private/client-y/big.ts", 5));
    write("c.jsonl", [{ type: "assistant", timestamp: ts(), message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [], usage } }]);

    const r = corpusReport(await loadSessions(365_000));
    expect(r).toMatchObject({ sessions: 3, byHarness: { "claude-code": 3 } });
    const row = r.rows.find((x) => x.id === "FIN_LARGE_READ")!;
    expect(row).toMatchObject({ hits: 2, needsFiles: false });
    expect(row.hitRate).toBeCloseTo(2 / 3);
    expect(row.monthlyUsd).toBeGreaterThan(0);
    // Each numeric option at half and double its default; the 2,000-line read stays above both thresholds.
    expect(row.sweep.map(({ option, value, hits }) => [option, value, hits])).toEqual([
      ["minTokens", 2_500, 2],
      ["minTokens", 10_000, 2],
      ["keepTokens", 500, 2],
      ["keepTokens", 2_000, 2],
    ]);
    expect(r.rows.find((x) => x.id === "FIN_UNUSED_MCP")?.needsFiles).toBe(true);
    expect(r.rows.find((x) => x.id === "FIN_MODEL_OVERKILL")?.crossSession).toBe(true);

    const md = corpusMarkdown(r);
    expect(md).toContain("Corpus: 3 sessions (claude-code 3)");
    expect(md).toMatch(/\| `FIN_LARGE_READ` \| 2 \| 66\.7% \|/);
    expect(md).toContain("| `FIN_MODEL_OVERKILL` | corpus only | n/a |");
    for (const out of [md, JSON.stringify(r)]) {
      expect(out).not.toContain("client-x");
      expect(out).not.toContain("SECRET-CONTENT");
    }
  });
});
