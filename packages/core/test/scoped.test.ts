import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { examine, scopeOf, scopedTargets } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

const project = (files: Record<string, string>, dirs: string[] = []) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-scoped-"));
  for (const d of dirs) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const [p, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), c);
  }
  return root;
};
const scoped = async (root: string) =>
  (await examine(root, harnesses, { global: false })).findings.filter((f) => f.ruleId === "INFO_PATH_SCOPED_INSTRUCTION");

beforeAll(() => {
  process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
});

describe("scopeOf", () => {
  const dirs = new Set(["packages/ui", "apps/web", "src/legacy", "docs"]);
  const isDir = (d: string) => dirs.has(d);
  it("reads a folder from the opening words", () => {
    expect(scopeOf("In `packages/ui`, use Tailwind for every style", isDir)).toBe("packages/ui");
    expect(scopeOf("When working in apps/web/: keep pages server-rendered", isDir)).toBe("apps/web");
    expect(scopeOf("Files under src/legacy must not get new features", isDir)).toBe("src/legacy");
    expect(scopeOf("For `docs`, write in the second person", isDir)).toBe("docs");
  });

  it("ignores layout facts, missing folders, globs, bare words and short lines", () => {
    for (const t of ["Tests live in packages/ui/test", "In packages/missing, use Tailwind", "In packages/*, use Tailwind", "In docs, write plainly", "In `packages/ui`", "Use Tailwind in packages/ui"])
      expect(scopeOf(t, isDir), t).toBeUndefined();
  });
});

describe("scopedTargets", () => {
  it("fills each harness's scoped location from its profile", () => {
    expect(scopedTargets("packages/ui", ["claude-code", "cursor", "copilot", "opencode"], harnesses)).toEqual([
      { harness: "claude-code", file: "packages/ui/CLAUDE.md", frontmatter: undefined },
      { harness: "cursor", file: ".cursor/rules/packages-ui.mdc", frontmatter: "globs: packages/ui/**\nalwaysApply: false" },
      { harness: "copilot", file: ".github/instructions/packages-ui.instructions.md", frontmatter: 'applyTo: "packages/ui/**"' },
    ]);
  });
});

describe("INFO_PATH_SCOPED_INSTRUCTION", () => {
  const md = [
    "# Project", // 1
    "- In `packages/ui`, use Tailwind and never inline styles", // 2
    "- When working in services/api: validate every request with Zod", // 3
    "- Tests live in packages/ui/test", // 4: layout fact
    "- Run pnpm test before pushing", // 5
    "", // 6
    "## `apps/web`", // 7: a section for one folder
    "- Keep pages server-rendered", // 8
    "- Use the app router", // 9
    "## Workflow", // 10
    "- Open a PR per issue", // 11
  ].join("\n");
  const dirs = ["packages/ui/test", "services/api", "apps/web"];

  it("reports two path-scoped lines and a folder section, with the suggested target per harness", async () => {
    const root = project({ "CLAUDE.md": md, "AGENTS.md": "- In `packages/ui`, use Tailwind and never inline styles\n" }, dirs);
    const found = await scoped(root);
    expect(found.map((f) => [f.files[0], f.line, f.data.kind, f.data.folder])).toEqual([
      ["AGENTS.md", 1, "line", "packages/ui"],
      ["CLAUDE.md", 2, "line", "packages/ui"],
      ["CLAUDE.md", 3, "line", "services/api"],
      ["CLAUDE.md", 7, "section", "apps/web"],
    ]);
    expect(found[1]!.data.targets).toBe("claude-code: packages/ui/CLAUDE.md");
    expect(found[0]!.data.targets).toBe("codex: packages/ui/AGENTS.md"); // AGENTS.md: codex has one, opencode none
    expect(found[3]!.message).toBe("CLAUDE.md:7: section of 2 lines applies only to apps/web/ but loads in every session");
  });

  it("honors minTokens and ignore, and skips files that are not root instructions", async () => {
    const opts = (o: object) => project({ "CLAUDE.md": md, "ctxmedic.config.json": JSON.stringify({ rules: { INFO_PATH_SCOPED_INSTRUCTION: ["on", o] } }) }, dirs);
    expect(await scoped(opts({ minTokens: 1000 }))).toEqual([]);
    expect((await scoped(opts({ ignore: ["packages/**", "apps/web"] }))).map((f) => f.line)).toEqual([3]);
    // A rule file that already lives in a scoped place is not reported.
    const rule = project({ ".cursor/rules/ui.mdc": "---\nglobs: packages/ui/**\n---\n- In `packages/ui`, use Tailwind and never inline styles\n" }, dirs);
    expect(await scoped(rule)).toEqual([]);
  });
});
