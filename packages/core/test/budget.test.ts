import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { apportion, countTokens, examine, LONG_EXAMPLE_TOKENS, PatientVitals, tokenBudget } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

const longExample = Array.from({ length: 60 }, (_, i) => `const value${i} = compute(${i}); // step ${i}`).join("\n");
const fixture = [
  "---", // 1 metadata
  "description: Project rules", // 2
  "---", // 3
  "# 🚀 Project ✨", // 4 heading with inline decoration
  "", // 5
  "This repository holds the billing API and its admin UI.", // 6 prose
  "", // 7
  "═══════════════════", // 8 banner: decoration
  "", // 9
  "## Rules", // 10
  "- Run `pnpm test` before every commit ✅", // 11 rules, inline decoration
  "- Keep handlers under 40 lines", // 12
  "Never edit files in gen/.", // 13 directive text: rules
  "", // 14
  "| Command | Purpose |", // 15 tables
  "|---|---|", // 16
  "| `pnpm dev` | start the server |", // 17
  "", // 18
  "---", // 19 hr: decoration
  "", // 20
  "## Examples", // 21
  "A request looks like this:", // 22 under an Examples heading: examples
  "```ts", // 23
  longExample, // 24-83
  "```", // 84
  "<!-- ctxmedic-disable-next-line WARN_CONTEXT_BLOAT -->", // 85 metadata
  "",
].join("\n");

describe("tokenBudget", () => {
  const b = tokenBudget(fixture);

  it("sums to the file total, whatever the per-line counts add up to", () => {
    expect(b.tokens).toBe(countTokens(fixture));
    expect(Object.values(b.byType).reduce((x, y) => x + y, 0)).toBe(b.tokens);
  });

  it("classifies each kind of section", () => {
    for (const t of ["rules", "examples", "tables", "prose", "headings", "decoration", "metadata"] as const) expect(b.byType[t], t).toBeGreaterThan(0);
    expect(b.byType.examples).toBeGreaterThan(LONG_EXAMPLE_TOKENS);
    // Without the example, "rules" is the largest part of this file.
    expect(b.byType.rules).toBeGreaterThan(b.byType.prose);
  });

  it("marks decoration and long examples as trimmable, largest first", () => {
    expect(b.trimmable.map(({ type, start, end }) => [type, start, end])).toEqual([
      ["examples", 22, 84],
      ["decoration", 8, 8],
      ["decoration", 19, 19],
    ]);
    // Inline emoji count as trimmable decoration too, without a block of their own.
    expect(b.trimmableTokens).toBeGreaterThan(b.trimmable.reduce((x, y) => x + y.tokens, 0));
    expect(b.trimmableTokens).toBeLessThanOrEqual(b.tokens);
  });

  it("keeps short examples, and a file without decoration has nothing to trim", () => {
    const small = tokenBudget("# Rules\n- Use pnpm\n\n```bash\npnpm test\n```\n");
    expect(small.trimmable).toEqual([]);
    expect(small.trimmableTokens).toBe(0);
    expect(tokenBudget("")).toMatchObject({ tokens: 0, trimmableTokens: 0, trimmable: [] });
  });

  it("apportions with the largest remainder, exactly to the total", () => {
    expect(apportion([1, 1, 1], 10)).toEqual([4, 3, 3]);
    expect(apportion([5, 0, 5], 3)).toEqual([2, 0, 1]);
    expect(apportion([0, 0], 4)).toEqual([0, 0]);
  });
});

describe("examine", () => {
  it("adds a validated budget for each instruction file to the vitals, largest first", async () => {
    process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-budget-"));
    fs.writeFileSync(path.join(root, "CLAUDE.md"), fixture);
    fs.writeFileSync(path.join(root, "AGENTS.md"), "- Use pnpm\n");
    fs.symlinkSync("AGENTS.md", path.join(root, ".cursorrules")); // the same file twice: counted once
    const ex = await examine(root, harnesses, { global: false });
    const vitals = PatientVitals.parse(ex.vitals);
    expect(vitals.tokenBudget.map((f) => f.rel)).toEqual(["CLAUDE.md", "AGENTS.md"]);
    for (const f of vitals.tokenBudget) expect(Object.values(f.byType).reduce((x, y) => x + y, 0)).toBe(f.tokens);
    expect(vitals.tokenBudget[0]!.tokens).toBe(ex.files.find((f) => f.rel === "CLAUDE.md")!.tokens);
  });

  it("counts a symlinked file once when the root itself is reached through a symlink", async () => {
    // Like macOS /var -> /private/var, but on every OS.
    process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-linked-"));
    fs.mkdirSync(path.join(base, "real"));
    fs.symlinkSync("real", path.join(base, "link"));
    const root = path.join(base, "link");
    fs.writeFileSync(path.join(root, "AGENTS.md"), "- Use pnpm\n");
    fs.symlinkSync("AGENTS.md", path.join(root, ".cursorrules"));
    const ex = await examine(root, harnesses, { global: false });
    expect(ex.vitals.tokenBudget.map((f) => f.rel)).toEqual(["AGENTS.md"]);
    expect(ex.files.find((f) => f.rel === ".cursorrules")!.realpath).toBe(path.join(root, "AGENTS.md"));
  });
});
