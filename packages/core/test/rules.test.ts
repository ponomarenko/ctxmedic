import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { applyFix, examine, HarnessProfile, findSecrets, noEffectPhrase, redactSecrets, similarity, wordSimilarity, type Examination } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

const shared = Array.from({ length: 40 }, (_, i) => `- Always follow coding convention number ${i} carefully.`).join("\n");

function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-"));
  const w = (p: string, c: string) => (fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }), fs.writeFileSync(path.join(root, p), c));
  w("CLAUDE.md", `# Project\n${shared}\n${"Lorem ipsum dolor sit amet. ".repeat(900)}\n`);
  w("AGENTS.md", `# Project\n${shared}\n@docs/extra.md\n`);
  w(".claude/skills/bad/SKILL.md", "no frontmatter here");
  w(".claude/skills/good/SKILL.md", "---\nname: good\ndescription: Formats SQL. Use when the user asks to format or lint SQL queries.\n---\nbody");
  w(".mcp.json", JSON.stringify({ mcpServers: { x: { env: { ANTHROPIC_API_KEY: "sk-ant-api03-" + "a1B2c3D4".repeat(5) } } } }));
  w(".cursor/rules/a.mdc", "---\nalwaysApply: true\n---\nrule");
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.symlinkSync("../missing.md", path.join(root, ".claude/skills/ghost"));
  return root;
}

describe("rules", () => {
  let root: string;
  let ex: Examination;
  beforeAll(async () => {
    process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    root = fixture();
    ex = await examine(root, harnesses);
  });
  const ids = () => ex.findings.map((f) => f.ruleId);

  it("detects each problem", () => {
    expect(ids()).toContain("ERR_BROKEN_LINK");
    expect(ids()).toContain("WARN_CONTEXT_BLOAT");
    expect(ids()).toContain("ERR_INVALID_SKILL");
    expect(ids()).toContain("CRIT_SECRET_LEAK");
    expect(ids()).toContain("INFO_UNSUPPORTED_SYNTAX"); // @import in AGENTS.md, read by codex/opencode
    expect(ids()).toContain("FIN_BLOAT_IGNORE");
    expect(ex.findings.filter((f) => f.ruleId === "ERR_INVALID_SKILL")).toHaveLength(1);
    expect(ex.vitals.harnesses).toEqual(expect.arrayContaining(["claude-code", "codex", "cursor"]));
  });

  it("never prints the raw secret", () => {
    expect(JSON.stringify(ex.findings)).not.toContain("a1B2c3D4a1B2c3D4");
  });

  it("applies the .cursorignore fix with a backup and dry-run first", async () => {
    const f = ex.findings.find((x) => x.ruleId === "FIN_BLOAT_IGNORE")!;
    const dry = await applyFix(f.fix!, { root, dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(fs.existsSync(path.join(root, ".cursorignore"))).toBe(false);
    const res = await applyFix(f.fix!, { root });
    expect(fs.readFileSync(path.join(root, ".cursorignore"), "utf8")).toContain("node_modules/");
    expect(fs.existsSync(path.join(res.backupDir, "manifest.json"))).toBe(true);
  });

  it("refuses to write outside the root", async () => {
    await expect(applyFix({ title: "x", ops: [{ kind: "write", path: "/tmp/../etc/ctxmedic", content: "" }] }, { root })).rejects.toThrow(/outside/);
  });
});

describe("helpers", () => {
  it("similarity", () => {
    expect(similarity(shared, shared + "\nanother extra line here")).toBeGreaterThan(0.9);
    expect(similarity(shared, "totally different content here")).toBe(0);
    const zh = "始终运行测试\n使用两个空格\n不要修改锁文件\n用英文写提交";
    expect(similarity(zh, `${zh}\n删除文件前询问`)).toBe(0.8);
    expect(similarity("yes\nno", "yes\nno")).toBe(0); // short Latin lines still say too little
  });
  it("secrets", () => {
    const t = `token = "ghp_${"x".repeat(36)}"\nOPENAI_API_KEY="Zq8vN3pL0aR7tY2mK9sD4fH6"`;
    expect(findSecrets(t)).toHaveLength(2);
    expect(redactSecrets(t)).not.toContain("Zq8vN3pL0aR7tY2mK9sD4fH6");
  });
  it("secrets scan stays linear on a hostile file", () => {
    const t = "-".repeat(200_000);
    const start = performance.now();
    findSecrets(t);
    redactSecrets(t);
    expect(performance.now() - start).toBeLessThan(1000); // the quadratic regex took ~30 s here
  });
});

describe("duplicates", () => {
  it("offers a lossless hub-and-spoke merge", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-dup-"));
    fs.writeFileSync(path.join(root, "CLAUDE.md"), shared + "\nOnly in claude: use pnpm for everything.");
    fs.writeFileSync(path.join(root, "AGENTS.md"), shared);
    const ex = await examine(root, harnesses, { global: false });
    const dup = ex.findings.find((f) => f.ruleId === "WARN_DUPLICATE_RULES")!;
    await applyFix(dup.fix!, { root });
    expect(fs.lstatSync(path.join(root, "AGENTS.md")).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toContain("Only in claude");
    const again = await examine(root, harnesses, { global: false });
    expect(again.findings.some((f) => f.ruleId === "WARN_DUPLICATE_RULES")).toBe(false);
  });
});

describe("duplicates: merge", () => {
  it("keeps short lines of the smaller file, and no unpaired code fence", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-dup-"));
    fs.writeFileSync(path.join(root, "CLAUDE.md"), `${shared}\n\`\`\`\na plain block that makes this file the larger one\n\`\`\``);
    fs.writeFileSync(path.join(root, "AGENTS.md"), `${shared}\nNo IE11\n先问我\n\`\`\`bash\nls\n\`\`\``);
    const ex = await examine(root, harnesses, { global: false });
    await applyFix(ex.findings.find((f) => f.ruleId === "WARN_DUPLICATE_RULES")!.fix!, { root });
    const merged = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8").split("## Merged from AGENTS.md")[1];
    expect(merged).toBe("\n\nNo IE11\n先问我\nls\n");
  });
});

describe("ERR_INVALID_SKILL trigger", () => {
  it.each([
    ["Deploys the service to production and checks its status.", true],
    ["Deploys the service to production. Use when the user asks for a release.", false],
    ["Розгортає сервіс у production. Використовуй, коли користувач просить реліз.", false],
    ["将服务部署到生产环境。当用户要求发布新版本或者回滚服务时使用。", false],
    ["部署服务", true], // too short in any language
  ])("%s", async (description, flagged) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-skill-"));
    fs.mkdirSync(path.join(root, ".claude/skills/deploy"), { recursive: true });
    fs.writeFileSync(path.join(root, ".claude/skills/deploy/SKILL.md"), `---\nname: deploy\ndescription: ${description}\n---\nbody`);
    const ex = await examine(root, harnesses, { global: false });
    expect(ex.findings.some((f) => f.ruleId === "ERR_INVALID_SKILL")).toBe(flagged);
  });
});

describe("schema defaults", () => {
  it("fills nested path sets when a harness omits them", () => {
    const h = HarnessProfile.parse({ id: "x", name: "X", contextLimit: 1000, files: { instructions: { project: ["AGENTS.md"] } } });
    expect(h.files.rules).toEqual({ project: [], global: [] });
    expect(h.files.instructions.global).toEqual([]);
  });
});

describe("WARN_STALE_REFERENCE", () => {
  const md = [
    "# Project", // 1
    "Helpers live in `src/api.ts` and `src/legacy/api.ts`.", // 2
    "See [the guide](docs/guide.md) and [old notes](docs/old.md#intro).", // 3
    "@docs/extra.md", // 4
    "Run `pnpm run lint` before you push, then `pnpm run lint:all`.", // 5
    "Not paths: `schema.ts`, `rules/`, `https://x.dev/a.md`, `/api/graph`, `~/.claude/CLAUDE.md`, `packages/*/src`, `docs/<RULE>.md`, `@ctxmedic/core`, `path/to/file.ts`, `--no-global`.", // 6
    "Build output: `dist/index.js`.", // 7
    "```bash", // 8
    "cat src/missing-in-a-code-block.ts", // 9
    "npm run deploy", // 10
    "```", // 11
  ].join("\n");
  const project = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-stale-"));
    for (const [p, c] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), c);
    }
    return root;
  };
  const stale = async (root: string) =>
    (await examine(root, harnesses, { global: false })).findings.filter((f) => f.ruleId === "WARN_STALE_REFERENCE").map((f) => [f.line, f.data.reference]);

  it("reports missing paths and scripts with their lines, and nothing else", async () => {
    const root = project({ "CLAUDE.md": md, "src/api.ts": "", "docs/guide.md": "", "package.json": JSON.stringify({ scripts: { lint: "x" } }) });
    expect(await stale(root)).toEqual([
      [2, "src/legacy/api.ts"],
      [3, "docs/old.md"],
      [4, "docs/extra.md"],
      [5, "lint:all"],
      [10, "deploy"],
    ]);
  });

  it("resolves paths from the file's own folder too, and honors its options", async () => {
    const root = project({ ".claude/skills/x/SKILL.md": "---\nname: x\ndescription: Use when testing\n---\nSee `docs/reference.md`, `docs/gone.md` and `api/src/a.ts`.", ".claude/skills/x/docs/reference.md": "", "packages/api/src/a.ts": "" });
    // docs/reference.md resolves from the skill's folder, api/src/a.ts from packages/ (a shortened monorepo path).
    expect(await stale(root)).toEqual([[5, "docs/gone.md"]]);
    const off = project({ "CLAUDE.md": md, "ctxmedic.config.json": JSON.stringify({ rules: { WARN_STALE_REFERENCE: ["on", { allow: ["docs/**", "src/**", "dist/**"], commands: false }] } }) });
    expect(await stale(off)).toEqual([]);
  });

  it("can be silenced for one line", async () => {
    const root = project({ "CLAUDE.md": "<!-- ctxmedic-disable-next-line WARN_STALE_REFERENCE -- made by setup -->\nSee `gen/schema.ts`.\nSee `gen/other.ts`." });
    expect(await stale(root)).toEqual([[3, "gen/other.ts"]]);
  });
});

describe("WARN_REPEATED_INSTRUCTION", () => {
  const project = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-repeat-"));
    for (const [p, c] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), c);
    }
    return root;
  };
  const repeats = async (root: string, global = false) =>
    (await examine(root, harnesses, { global })).findings.filter((f) => f.ruleId === "WARN_REPEATED_INSTRUCTION");
  const claude = [
    "# Project", // 1
    "- Run `pnpm test` before every commit.", // 2
    "- Keep functions small and focused on one task", // 3
    "## Workflow", // 4
    "* run `pnpm test`   before every commit", // 5: same as 2 after normalizing
    "- [ ] **Keep functions small** and focused on one task.", // 6: same as 3
    "", // 7
    "Example:", // 8: too short to compare
    "Example:", // 9
    "```bash", // 10
    "- Run `pnpm test` before every commit.", // 11: code, not an instruction
    "```", // 12
    "| Never push directly to the main branch |", // 13: table
    "Never push directly to the main branch.", // 14
  ].join("\n");

  it("reports repeats inside a file and across files of one harness; the fix removes only the in-file ones", async () => {
    const root = project({
      "CLAUDE.md": claude,
      ".claude/rules/git.md": "# Git\n\n- Never push directly to the main branch\n", // always on: no frontmatter
      ".claude/rules/scoped.md": "---\npaths: [\"src/**\"]\n---\n- Run `pnpm test` before every commit.\n", // loads on demand
      "AGENTS.md": "- Keep functions small and focused on one task\n", // another harness
    });
    const found = await repeats(root);
    expect(found.map((f) => [f.files, f.line, f.data.first, f.data.sameFile])).toEqual([
      [["CLAUDE.md"], 5, "CLAUDE.md:2", true],
      [["CLAUDE.md"], 6, "CLAUDE.md:3", true],
      [[".claude/rules/git.md", "CLAUDE.md"], 3, "CLAUDE.md:14", false],
    ]);
    expect(found[0]!.data.harness).toBe("claude-code");
    expect(found[0]!.fix).toEqual(found[1]!.fix); // one fix cleans the whole file
    expect(found[2]!.fix).toBeUndefined();

    await applyFix(found[0]!.fix!, { root, force: true });
    const fixed = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8").split("\n");
    expect(fixed).toEqual(claude.split("\n").filter((_, i) => i !== 4 && i !== 5));
    expect(fs.readFileSync(path.join(root, ".claude/rules/git.md"), "utf8")).toContain("Never push");
    expect((await repeats(root)).map((f) => f.line)).toEqual([3]); // only the cross-file repeat is left
  });

  it("removes a list item with its continuation lines, and keeps a repeat a disable comment silences", async () => {
    const text = [
      "- Prefer composition over inheritance in services", // 1
      "  and in UI components alike.", // 2
      "", // 3
      "Other text that is long enough to compare.", // 4
      "- Prefer composition over inheritance in services", // 5
      "  and in UI components alike.", // 6
      "<!-- ctxmedic-disable-next-line WARN_REPEATED_INSTRUCTION -- on purpose -->", // 7
      "Other text that is long enough to compare.", // 8
      "Other text that is long enough to compare.", // 9
    ].join("\n");
    const root = project({ "CLAUDE.md": text });
    const found = await repeats(root);
    expect(found.map((f) => f.line)).toEqual([5, 9]);
    expect(found[0]!.fix!.title).toBe("Remove 2 repeated instructions from CLAUDE.md");
    await applyFix(found[0]!.fix!, { root, force: true });
    expect(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8")).toBe([1, 2, 3, 4, 7, 8].map((n) => text.split("\n")[n - 1]).join("\n"));
  });

  it("honors minChars, compares global files without fixing them, and masks secrets in the preview", async () => {
    const line = "- Use the staging key sk-ant-api03-" + "a1B2c3D4".repeat(5) + " for tests";
    fs.mkdirSync(path.join(process.env.CTXMEDIC_HOME!, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(process.env.CTXMEDIC_HOME!, ".claude/CLAUDE.md"), `${line}\n`);
    const root = project({ "CLAUDE.md": `${line}\n- Short rule here\n- Short rule here\n` });
    const found = await repeats(root, true);
    expect(found.map((f) => [f.files, f.line])).toEqual([[["CLAUDE.md", "~/.claude/CLAUDE.md"], 1]]);
    expect(JSON.stringify(found)).not.toContain("a1B2c3D4a1B2c3D4");
    const strict = project({ "CLAUDE.md": "- Short rule here\n- Short rule here\n", "ctxmedic.config.json": JSON.stringify({ extends: "ctxmedic:strict" }) });
    expect((await repeats(strict)).map((f) => f.line)).toEqual([2]);
    fs.rmSync(path.join(process.env.CTXMEDIC_HOME!, ".claude"), { recursive: true });
  });
});

describe("INFO_NO_EFFECT_INSTRUCTION", () => {
  it("matches whole vague instructions, with fillers, contractions and adjective runs", () => {
    const vague = [
      "Write clean code.",
      "Always write clean, maintainable and well-structured code",
      "You should follow best practices.",
      "**Important:** make sure to follow industry best practices at all times",
      "Please keep the code readable",
      "Make sure the code is high-quality and bug-free.",
      "Code should be clean and efficient",
      "Don't make mistakes!",
      "Avoid bugs",
      "Be careful.",
      "Use your best judgment",
      "Use common sense",
      "Do your best",
      "Write good tests",
      "Follow good coding practices where possible",
    ];
    for (const line of vague) expect(noEffectPhrase(line), line).toBeDefined();
  });

  it("leaves concrete lines alone, even when they share the words", () => {
    const concrete = [
      "Write tests with Vitest",
      "Write clean code in src/ only; generated code lives in gen/",
      "Follow the best practices in docs/style.md",
      "Keep functions under 40 lines",
      "Avoid bugs in the parser by fuzzing it with `pnpm fuzz`",
      "Be concise: answer in three sentences or fewer",
      "Use pnpm, never npm",
      "Code should be formatted with Prettier",
      "Write code",
      "Do not make network calls",
      "Make sure",
    ];
    for (const line of concrete) expect(noEffectPhrase(line), line).toBeUndefined();
  });

  const project = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-noeffect-"));
    for (const [p, c] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), c);
    }
    return root;
  };
  const found = async (root: string) =>
    (await examine(root, harnesses, { global: false })).findings.filter((f) => f.ruleId === "INFO_NO_EFFECT_INSTRUCTION").map((f) => [f.files[0], f.line, f.severity]);

  it("reports each vague line in instructions, rules and skills, but not headings or code", async () => {
    const root = project({
      "CLAUDE.md": "# Write clean code\n\n- Write clean code.\n- Write tests with Vitest\n\n```md\nFollow best practices\n```\nFollow best practices.\n",
      ".cursor/rules/style.mdc": "---\nalwaysApply: true\n---\n- Be thorough\n",
      ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Use when reviewing a pull request\n---\nUse your judgment.\n",
    });
    expect(await found(root)).toEqual([
      [".claude/skills/review/SKILL.md", 5, "info"],
      [".cursor/rules/style.mdc", 4, "info"],
      ["CLAUDE.md", 3, "info"],
      ["CLAUDE.md", 9, "info"],
    ]);
  });

  it("takes extra phrases from the config, and the strict preset raises it to a warning", async () => {
    const root = project({
      "CLAUDE.md": "- Think like a senior engineer\n- Write clean code\n",
      "ctxmedic.config.json": JSON.stringify({ extends: "ctxmedic:strict", rules: { INFO_NO_EFFECT_INSTRUCTION: ["warning", { phrases: ["think like a (senior|staff) engineer"] }] } }),
    });
    expect(await found(root)).toEqual([
      ["CLAUDE.md", 1, "warning"],
      ["CLAUDE.md", 2, "warning"],
    ]);
  });

  it("stays fast on a hostile line", () => {
    const start = performance.now();
    noEffectPhrase("write " + "clean and ".repeat(5000) + "code");
    noEffectPhrase("clean ".repeat(23) + "x");
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("INFO_SKILL_STRUCTURE", () => {
  const skill = (body: string) => `---\nname: s\ndescription: Deploys the app. Use when asked to deploy.\n---\n${body}\n`;
  const fence = "```";
  const run = async (body: string, extra: Record<string, string> = {}, config?: object) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-structure-"));
    const files = { ".claude/skills/s/SKILL.md": skill(body), ...extra, ...(config ? { "ctxmedic.config.json": JSON.stringify(config) } : {}) };
    for (const [p, c] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), c);
    }
    return (await examine(root, harnesses, { global: false })).findings.filter((f) => f.ruleId === "INFO_SKILL_STRUCTURE").map((f) => f.data.problem);
  };
  const good = [
    "1. Build: `docker build -t app .` It should print `Successfully tagged`.",
    "2. Push: `docker push registry/app`.",
    "3. Check the digest is printed.",
    "",
    "## Errors",
    "",
    "| Failure | Fix |",
    "|---|---|",
    "| `denied` | Run `docker login` and repeat step 2. |",
  ].join("\n");

  it("passes a procedure with numbered steps, checks and recovery", async () => {
    expect(await run(good)).toEqual([]);
  });

  it("leaves reference skills and numbered tips alone", async () => {
    expect(await run("## Style\n\n- Prefer short names.\n- Keep functions small.\n\nUse tabs.")).toEqual([]);
    expect(await run("1. Does it need to exist?\n2. Is it in the codebase already?\n3. Is it one line?")).toEqual([]);
  });

  it("reports each missing part of a procedure", async () => {
    const blocks = `${fence}bash\ndocker build .\n${fence}\n\n${fence}bash\ndocker push app\n${fence}`;
    expect(await run(blocks)).toEqual(["unnumbered", "no-verification", "no-recovery"]);
    const steps = "1. Build: `docker build .`\n2. Push: `docker push app`\n3. Verify the digest.";
    expect(await run(`${steps}\n\nIf the push fails, run \`docker login\`.`)).toEqual([]);
    expect(await run(`${steps}\n\n## Troubleshooting\n\nIf anything goes wrong, try again.`)).toEqual(["retry-only"]);
    expect(await run(`${steps}\n\nIf anything goes wrong, try again.`)).toEqual(["retry-only"]);
  });

  it("reports a .mcp.json next to any skill, and honors minSteps", async () => {
    expect(await run("Reference only.", { ".claude/skills/s/.mcp.json": "{}" })).toEqual(["mcp-config"]);
    const steps = "1. Run `make build`.\n2. Run `make push`.\n3. Run `make deploy`.";
    expect(await run(steps)).toEqual(["no-verification", "no-recovery"]);
    expect(await run(steps, {}, { rules: { INFO_SKILL_STRUCTURE: ["on", { minSteps: 5 }] } })).toEqual([]);
  });
});

describe("WARN_SKILL_BUDGET", () => {
  const skill = (name: string, description: string, body = "Steps go here.") => `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`;
  const project = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-skills-"));
    for (const [p, c] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), c);
    }
    return root;
  };
  const found = async (root: string) =>
    (await examine(root, harnesses, { global: false })).findings.filter((f) => f.ruleId === "WARN_SKILL_BUDGET").map((f) => [f.data.kind, f.files]);
  const big = Array.from({ length: 900 }, (_, i) => `- Step ${i}: check the migration file and its rollback script carefully.`).join("\n");

  it("reports an oversized skill and an overlapping pair, and leaves distinct skills alone", async () => {
    const root = project({
      ".claude/skills/migrate/SKILL.md": skill("migrate", "Writes database migrations. Use when the user asks to change the schema.", big),
      ".claude/skills/cluster/SKILL.md": skill("cluster", "Cluster and organize keywords into topical groups. Use when the user asks to group keywords or build keyword clusters."),
      ".claude/skills/keywords/SKILL.md": skill("keywords", "Cluster a list of keywords into topical groups mapped to pages, with organized clusters."),
      ".claude/skills/sql/SKILL.md": skill("sql", "Formats SQL. Use when the user asks to format or lint SQL queries."),
      ".claude/skills/review/SKILL.md": skill("review", "Reviews pull requests for security issues. Use when asked to review a PR."),
    });
    expect(await found(root)).toEqual([
      ["size", [".claude/skills/migrate/SKILL.md"]],
      ["overlap", [".claude/skills/cluster/SKILL.md", ".claude/skills/keywords/SKILL.md"]],
    ]);
  });

  it("honors its options and the strict preset", async () => {
    const files = { ".claude/skills/a/SKILL.md": skill("a", "Formats SQL. Use when the user asks to format SQL.", "x ".repeat(4000)) };
    expect(await found(project(files))).toEqual([]);
    expect(await found(project({ ...files, "ctxmedic.config.json": JSON.stringify({ extends: "ctxmedic:strict" }) }))).toEqual([["size", [".claude/skills/a/SKILL.md"]]]);
    expect(await found(project({ ...files, "ctxmedic.config.json": JSON.stringify({ rules: { WARN_SKILL_BUDGET: ["on", { tokens: 100 }] } }) }))).toEqual([["size", [".claude/skills/a/SKILL.md"]]]);
  });

  it("reports skill descriptions that add up past the budget, once per harness", async () => {
    const files = Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [`.claude/skills/s${i}/SKILL.md`, skill(`s${i}`, `Handles task number ${i}. ${"Use when the user asks about this exact topic. ".repeat(i + 1)}`)]),
    );
    const descriptions = async (root: string) => (await found(root)).filter(([kind]) => kind === "descriptions");
    expect(await descriptions(project(files))).toEqual([]);
    const tight = await descriptions(project({ ...files, "ctxmedic.config.json": JSON.stringify({ rules: { WARN_SKILL_BUDGET: ["on", { descriptionTokens: 50 }] } }) }));
    expect(tight).toEqual([["descriptions", Array.from({ length: 6 }, (_, i) => `.claude/skills/s${5 - i}/SKILL.md`)]]);
  });

  it("compares content words, so trigger boilerplate and word forms do not count", () => {
    expect(wordSimilarity("Use when the user asks to format SQL", "Use when the user asks to review a PR")).toBe(0);
    expect(wordSimilarity("Organizes keywords", "organize keyword")).toBe(1);
  });
});
