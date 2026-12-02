import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { ClinicalReport } from "@ctxmedic/clinical";
import { RuleInfo } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";
import { fixture } from "./statuslineFixture.js";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const bin = path.join(pkg, "dist/index.js");
let home: string;

const project = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-cli-"));
  for (const [rel, text] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), text);
  return root;
};
const run = (args: string[], cwd: string) =>
  spawnSync(process.execPath, [bin, ...args, "--no-global", "--no-finops"], { cwd, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
const snapshot = (root: string) => fs.readdirSync(root, { recursive: true, encoding: "utf8" }).sort();

beforeAll(() => {
  // Rebuild so the test runs the current source, not a stale dist/.
  execFileSync("pnpm", ["exec", "tsup"], { cwd: pkg, stdio: "ignore" });
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
}, 60_000);

describe("cli", () => {
  it("checkup --json prints a valid ClinicalReport and exits 0 when healthy", () => {
    const r = run(["checkup", ".", "--json"], project({ "CLAUDE.md": "# Project\nUse pnpm." }));
    expect(r.status).toBe(0);
    expect(ClinicalReport.parse(JSON.parse(r.stdout)).counts.resuscitation).toBe(0);
  });

  it("checkup --tokens shows the budget by section type, and --json carries it", () => {
    const md = "# Project 🚀\n- Use pnpm, never npm\n\n| a | b |\n|---|---|\n\n---\n";
    const root = project({ "CLAUDE.md": md });
    const r = run(["checkup", ".", "--tokens"], root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Token budget by section");
    expect(r.stdout).toMatch(/CLAUDE\.md\s+\d+ tokens/);
    expect(r.stdout).toMatch(/rules \d+%/);
    expect(r.stdout).toMatch(/✂ \d+ tokens trimmable: decoration line 7/);
    const budget = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout)).patient.tokenBudget;
    expect(budget.map((f) => f.rel)).toEqual(["CLAUDE.md"]);
    expect(Object.values(budget[0]!.byType).reduce((a, b) => a + b, 0)).toBe(budget[0]!.tokens);
  });

  it("a checked-in config cannot silence a leaked key; --unlock and CTXMEDIC_UNLOCK can, and say so", () => {
    const key = "sk-ant-api03-" + "a1B2c3D4".repeat(5);
    const root = project({ ".mcp.json": JSON.stringify({ mcpServers: { x: { env: { ANTHROPIC_API_KEY: key } } } }), "ctxmedic.config.json": JSON.stringify({ rules: { CRIT_SECRET_LEAK: "off" } }) });
    execFileSync("git", ["init", "-q"], { cwd: root });
    const locked = run(["checkup", ".", "--json"], root);
    expect(locked.status).toBe(1); // the CI gate still fails
    const r = ClinicalReport.parse(JSON.parse(locked.stdout));
    expect(r.diagnoses.map((d) => d.code)).toEqual(expect.arrayContaining(["CRIT_SECRET_LEAK", "WARN_LOCKED_SETTING"]));
    expect(r.unlocked).toEqual([]);

    const flag = run(["checkup", ".", "--unlock", "CRIT_SECRET_LEAK"], root);
    expect(flag.status).toBe(0);
    expect(flag.stdout).toContain("Security rules unlocked for this run: CRIT_SECRET_LEAK (--unlock)");
    const env = spawnSync(process.execPath, [bin, "checkup", ".", "--json", "--no-global", "--no-finops"], { cwd: root, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, CTXMEDIC_UNLOCK: "CRIT_SECRET_LEAK" } });
    expect(ClinicalReport.parse(JSON.parse(env.stdout)).unlocked).toEqual([{ rule: "CRIT_SECRET_LEAK", via: "CTXMEDIC_UNLOCK" }]);
    const bad = run(["checkup", ".", "--unlock", "WARN_CONTEXT_BLOAT"], root);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("not a locked rule");
  });

  it("exits 1 on critical findings", () => {
    const key = "sk-ant-api03-" + "a1B2c3D4".repeat(5);
    const root = project({ ".mcp.json": JSON.stringify({ mcpServers: { x: { env: { ANTHROPIC_API_KEY: key } } } }) });
    // A secret is critical only when exposed: inside a git repo and not ignored.
    execFileSync("git", ["init", "-q"], { cwd: root });
    const r = run(["checkup", ".", "--json"], root);
    expect(r.status).toBe(1);
    expect(ClinicalReport.parse(JSON.parse(r.stdout)).counts.resuscitation).toBeGreaterThan(0);
    expect(r.stdout).not.toContain(key);
  });

  it("--fail-on sets which findings exit 1, for git hooks (#86)", () => {
    // The same rules in three harness files: 🟡 duplicates only.
    const rules = "# Project\n\n- Use TypeScript strict mode.\n- Run `pnpm test` before every push.\n- Keep functions under 40 lines.\n";
    const root = project({ "CLAUDE.md": rules, "AGENTS.md": rules, ".cursorrules": rules });
    const counts = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout)).counts;
    expect(counts.resuscitation).toBe(0);
    expect(counts.therapy).toBeGreaterThan(0);
    expect(run(["checkup", "."], root).status).toBe(0); // critical is the default
    expect(run(["checkup", ".", "--fail-on", "warning"], root).status).toBe(1);
    expect(run(["checkup", ".", "--fail-on", "info"], root).status).toBe(1);
    expect(run(["checkup", ".", "--fail-on", "bogus"], root).status).not.toBe(0);
  });

  it("init writes starter files that score 100 for every harness, links instead of copying, never overwrites (#80)", () => {
    const init = (root: string, ...args: string[]) => spawnSync(process.execPath, [bin, "init", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
    const score = (root: string) => {
      const r = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout));
      return { score: r.healthScore, findings: r.diagnoses.map((d) => `${d.finding.ruleId}: ${d.finding.message}`) };
    };
    const empty = () => {
      const root = project({});
      execFileSync("git", ["init", "-q"], { cwd: root });
      return root;
    };
    for (const h of harnesses) {
      const root = empty();
      const skill = h.files.skill?.project?.length ? ["--skill", "deploy-preview"] : [];
      expect(init(root, h.id, ...skill).status, h.id).toBe(0);
      expect(score(root), h.id).toEqual({ score: 100, findings: [] });
    }
    // Several harnesses in one project share one file instead of duplicating it.
    const root = empty();
    for (const id of ["codex", "claude-code", "copilot"]) expect(init(root, id).status).toBe(0);
    expect(fs.readlinkSync(path.join(root, "CLAUDE.md"))).toBe("AGENTS.md");
    expect(fs.readlinkSync(path.join(root, ".github/copilot-instructions.md"))).toBe("../AGENTS.md");
    expect(score(root)).toEqual({ score: 100, findings: [] });
    fs.writeFileSync(path.join(root, "AGENTS.md"), "mine\n");
    expect(init(root, "codex").stdout).toContain("already exists");
    expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("mine\n");
    expect(init(root, "nope").status).toBe(2);
    expect(init(root, "cursor", "--skill", "x").status).toBe(2);
    expect(init(root, "claude-code", "--skill", "../x").status).toBe(2);
  }, 60_000);

  it("treat --all --dry-run -y leaves files unchanged", () => {
    const root = project({ ".cursorrules": "Use TypeScript strict mode everywhere." });
    fs.mkdirSync(path.join(root, "dist"));
    const before = snapshot(root);
    const r = run(["treat", "--all", "--dry-run", "-y"], root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("dry-run");
    expect(snapshot(root)).toEqual(before);
  });

  it("restore lists backups and undoes treat", () => {
    const root = project({ ".cursorrules": "Use TypeScript strict mode everywhere." });
    fs.mkdirSync(path.join(root, "dist"));
    expect(spawnSync(process.execPath, [bin, "restore"], { cwd: root, encoding: "utf8" }).stdout).toContain("nothing to restore");
    expect(run(["treat", "--all", "-y"], root).status).toBe(0);
    expect(fs.existsSync(path.join(root, ".cursorignore"))).toBe(true);
    expect(spawnSync(process.execPath, [bin, "restore"], { cwd: root, encoding: "utf8" }).stdout).toMatch(/\d{4}-\d{2}-\d{2}T.*\n/);
    const r = spawnSync(process.execPath, [bin, "restore", "latest"], { cwd: root, encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(root, ".cursorignore"))).toBe(false);
  });

  it("explain prints every rule, with effective options; unknown ids get close matches", () => {
    const root = project({ "ctxmedic.config.json": JSON.stringify({ rules: { FIN_LARGE_READ: ["on", { minTokens: 8000 }] } }) });
    const cli = (...args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
    const list = RuleInfo.array().parse(JSON.parse(cli("rules", "--json").stdout));
    expect(list.length).toBeGreaterThan(25);
    for (const r of list) {
      const out = cli("explain", r.id);
      expect(out.status, r.id).toBe(0);
      expect(out.stdout, r.id).toContain(r.id);
      expect(out.stdout, r.id).toMatch(/\nWhy\n.+/); // every built-in rule has a docs page with a Why section
      expect(out.stdout, r.id).toContain(`Docs: ${r.docs}`);
    }

    const read = cli("explain", "large_read").stdout; // a unique id without its prefix
    expect(read).toContain("FIN_LARGE_READ  Gluttony");
    expect(read).toMatch(/minTokens\s+8000\s+\(default 5000\)/);
    expect(read).toMatch(/keepTokens\s+1000\n/);
    const json = JSON.parse(cli("explain", "FIN_LARGE_READ", "--json").stdout);
    expect(json).toMatchObject({ id: "FIN_LARGE_READ", changed: { minTokens: 8000 } });
    expect(json.why).toContain("prompt cache");

    const typo = cli("explain", "WARN_CONTEXT_BLOT");
    expect(typo.status).toBe(2);
    expect(typo.stderr).toContain("Did you mean: WARN_CONTEXT_BLOAT?");
    expect(cli("explain", "repeated").stderr).toContain("FIN_REPEATED_COMMAND, FIN_REPEATED_FETCH, FIN_REPEATED_READ");
    expect(cli("explain", "xyz").stderr).toContain("List all rules: ctxmedic rules");
  }, 60_000); // one CLI process per rule: ~7 s on CI runners

  it("statusline: the binary answers under 100 ms with a warm cache and reads Claude Code's stdin", () => {
    const home = fixture();
    const run = (input = "") => {
      const start = performance.now();
      const r = spawnSync(process.execPath, [bin, "statusline"], { cwd: "/", input, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
      return { ...r, ms: performance.now() - start };
    };
    run(); // warm the file cache
    const best = Math.min(...[1, 2, 3].map(() => run().ms));
    expect(best).toBeLessThan(100);
    const r = run(JSON.stringify({ workspace: { current_dir: "/p" } }));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^🩺 82 ↑12 · 2 urgent · today \$/);
  });

  it("rules lists every rule with the level and options from the config", () => {
    const config = { rules: { INFO_UNSUPPORTED_SYNTAX: "off", WARN_CONTEXT_BLOAT: ["on", { tokens: 6000 }] } };
    const root = project({ "ctxmedic.config.json": JSON.stringify(config) });
    const rules = (...args: string[]) => spawnSync(process.execPath, [bin, "rules", ".", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

    const json = rules("--json");
    expect(json.status).toBe(0);
    const list = RuleInfo.array().parse(JSON.parse(json.stdout));
    const byId = Object.fromEntries(list.map((r) => [r.id, r]));
    expect(byId.INFO_UNSUPPORTED_SYNTAX!.level).toBe("off");
    expect(byId.WARN_CONTEXT_BLOAT!.changed).toEqual({ tokens: 6000 });
    expect(byId.FIN_CONTEXT_SNOWBALL!.source).toBe("session-logs");
    expect(byId.FIN_CONTEXT_SNOWBALL!.options).toEqual({ steps: 35, heavySteps: 10 });

    const text = rules().stdout;
    expect(text).toMatch(/INFO_UNSUPPORTED_SYNTAX\s+off/);
    expect(text).toMatch(/WARN_CONTEXT_BLOAT\s+on.*tokens=6000/);

    fs.writeFileSync(path.join(root, "ctxmedic.config.json"), JSON.stringify({ rules: { NOPE: "off" } }));
    const bad = rules();
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("ctxmedic.config.json");
  });

  it("checkup --plugins loads plugins from node_modules and lists them in --json", () => {
    const root = project({ "CLAUDE.md": "TODO\n", "ctxmedic.config.json": JSON.stringify({ plugins: ["ctxmedic-plugin-demo"] }) });
    const dir = path.join(root, "node_modules", "ctxmedic-plugin-demo");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "ctxmedic-plugin-demo", version: "2.0.0", type: "module", main: "index.js" }));
    fs.writeFileSync(
      path.join(dir, "index.js"),
      `export default { namespace: "demo", rules: [{ id: "demo/NO_TODO", meta: { description: "No TODO lines", type: "suggestion", docs: "", fixable: false }, check: ({ files }) => files.filter((f) => f.text && f.text.includes("TODO")).map((f) => ({ ruleId: "demo/NO_TODO", severity: "warning", message: "todo", files: [f.rel], data: {} })) }] };`,
    );
    const on = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json", "--plugins"], root).stdout));
    expect(on.plugins).toEqual([{ name: "ctxmedic-plugin-demo", version: "2.0.0", loaded: true, rules: ["demo/NO_TODO"] }]);
    const off = run(["checkup", "."], root);
    expect(off.stdout).toContain("plugins not loaded: ctxmedic-plugin-demo");
  });
});

